import type {
  CalculatedMetrics,
  DataFreshness,
  EnrichedGame,
  FilterCondition,
  FilterGroup,
  GameRecord,
  GameSnapshot,
  HiddenGemCategory,
  HiddenGemResult,
  HiddenGemWeights,
  MetricFieldKey,
  SortRule,
  TrendingCategory,
  TrendingWindow,
} from '../types/mt';

export const DEFAULT_HIDDEN_GEM_WEIGHTS: HiddenGemWeights = {
  growth: 30,
  engagement: 20,
  consistency: 20,
  ccuToVisits: 15,
  recentActivity: 10,
  historical: 5,
};

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  const n = Math.abs(count);
  return `${count.toLocaleString('en-US')} ${n === 1 ? singular : plural}`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 999_500_000_000) return `${(value / 1_000_000_000_000).toFixed(2)}T`;
  if (abs >= 999_500_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 999_500) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toLocaleString('en-US');
}

export function formatExactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function formatPercent(value: number | null | undefined, signed = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const prefix = signed && value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(1)}%`;
}

export function calculateLikeRatio(likes: number | null, dislikes: number | null): number | null {
  if (likes === null || dislikes === null) return null;
  const total = likes + dislikes;
  if (total <= 0) return null;
  return (likes / total) * 100;
}

export function isTrustedSnapshot(
  snap: Pick<GameSnapshot, 'ccu' | 'collectionStatus'>
): boolean {
  return (
    snap.ccu !== null &&
    snap.collectionStatus !== 'unavailable' &&
    snap.collectionStatus !== 'suspect' &&
    snap.collectionStatus !== 'partial'
  );
}

export interface PollBatchQualityResult {
  isSuspect: boolean;
  reason: string | null;
  movedCount: number;
  comparedTopCount: number;
  returnedCount: number;
  previousCount: number;
}

/**
 * Flags a poll batch as "suspect" when either:
 * 1) The poll returns fewer games than the previous tracked batch (partial poll), OR
 * 2) More than 20% of the top 50 games by prior CCU move > 20% in a single interval.
 */
export function evaluatePollBatchQuality(
  prevGames: Array<{ universeId: number; playing: number | null }>,
  nextBatch: Array<{ universeId: number; playing: number | null }>,
  options: { checkCoverage?: boolean } = {}
): PollBatchQualityResult {
  const previousCount = prevGames.length;
  const returnedCount = nextBatch.length;
  const reasons: string[] = [];

  if (options.checkCoverage !== false && previousCount > 0 && returnedCount < previousCount) {
    reasons.push(
      `Partial poll returned ${returnedCount.toLocaleString('en-US')} games vs ${previousCount.toLocaleString('en-US')} previously tracked`
    );
  }

  const nextByUniverse = new Map<number, number | null>();
  for (const item of nextBatch) {
    nextByUniverse.set(item.universeId, item.playing);
  }

  const top50Prev = [...prevGames]
    .filter((g) => typeof g.playing === 'number' && Number.isFinite(g.playing) && g.playing > 0)
    .sort((a, b) => (b.playing as number) - (a.playing as number))
    .slice(0, 50);

  let comparedTopCount = 0;
  let movedCount = 0;
  for (const prev of top50Prev) {
    if (!nextByUniverse.has(prev.universeId)) continue;
    const nextCcu = nextByUniverse.get(prev.universeId);
    if (typeof nextCcu !== 'number' || !Number.isFinite(nextCcu)) continue;
    comparedTopCount += 1;
    const pctMove = Math.abs(nextCcu - (prev.playing as number)) / (prev.playing as number);
    if (pctMove > 0.2) {
      movedCount += 1;
    }
  }

  if (comparedTopCount >= 5 && movedCount / comparedTopCount > 0.2) {
    const sharePct = Math.round((movedCount / comparedTopCount) * 100);
    reasons.push(
      `Anomalous interval: ${movedCount} of top ${comparedTopCount} games (${sharePct}%) moved over 20% in one poll`
    );
  }

  return {
    isSuspect: reasons.length > 0,
    reason: reasons.length > 0 ? reasons.join(' · ') : null,
    movedCount,
    comparedTopCount,
    returnedCount,
    previousCount,
  };
}

export function findSnapshotNearTime(
  snapshots: GameSnapshot[],
  targetMs: number,
  maxToleranceMs: number
): GameSnapshot | null {
  let best: GameSnapshot | null = null;
  let bestDiff = Infinity;
  for (const snap of snapshots) {
    if (!isTrustedSnapshot(snap)) continue;
    const t = new Date(snap.collectedAt).getTime();
    const diff = Math.abs(t - targetMs);
    if (diff <= maxToleranceMs && diff < bestDiff) {
      bestDiff = diff;
      best = snap;
    }
  }
  return best;
}

export function computeDataFreshness(lastSyncedAt: string | null, nowMs: number): DataFreshness {
  if (!lastSyncedAt) return 'unavailable';
  const ageMin = (nowMs - new Date(lastSyncedAt).getTime()) / 60_000;
  if (ageMin <= 15) return 'live';
  if (ageMin <= 180) return 'recent';
  if (ageMin <= 1440) return 'historical';
  return 'stale';
}

export function calculateMetricsForGame(
  game: GameRecord,
  rawSnapshots: GameSnapshot[],
  nowMs: number = Date.now()
): CalculatedMetrics {
  const sorted = [...rawSnapshots].sort(
    (a, b) => new Date(a.collectedAt).getTime() - new Date(b.collectedAt).getTime()
  );

  const validCcuSnaps = sorted.filter((s) => isTrustedSnapshot(s));
  const latestRawSnap = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const latestRawIsSuspect =
    latestRawSnap !== null &&
    (latestRawSnap.collectionStatus === 'suspect' || latestRawSnap.collectionStatus === 'partial');

  const likeRatio = calculateLikeRatio(game.likes, game.dislikes);
  const favoritesToVisitsRatio =
    game.favorites !== null && game.visits !== null && game.visits > 0
      ? (game.favorites / game.visits) * 100
      : null;
  const visitToCcuRatio =
    game.visits !== null && game.playing !== null && game.playing > 0
      ? game.visits / game.playing
      : null;

  const latestValid = validCcuSnaps.length > 0 ? validCcuSnaps[validCcuSnaps.length - 1] : null;
  const latestCcu = latestRawIsSuspect
    ? latestValid?.ccu ?? null
    : game.playing ?? latestValid?.ccu ?? null;
  const latestTimeMs = latestValid
    ? new Date(latestValid.collectedAt).getTime()
    : game.lastSyncedAt
    ? new Date(game.lastSyncedAt).getTime()
    : nowMs;

  const calcWindowDelta = (windowHours: number, toleranceHours: number) => {
    if (latestCcu === null || validCcuSnaps.length < 2) return { abs: null, pct: null };
    const targetMs = latestTimeMs - windowHours * 3600_000;
    const base = findSnapshotNearTime(validCcuSnaps, targetMs, toleranceHours * 3600_000);
    if (!base || base.ccu === null || base.collectedAt === latestValid?.collectedAt) {
      return { abs: null, pct: null };
    }
    const abs = latestCcu - base.ccu;
    const pct = base.ccu > 0 ? (abs / base.ccu) * 100 : null;
    return { abs, pct };
  };

  const d10m = calcWindowDelta(10 / 60, 6 / 60);
  const d30m = calcWindowDelta(30 / 60, 15 / 60);
  const d1h = calcWindowDelta(1, 0.75);
  const d6h = calcWindowDelta(6, 2);
  const d24h = calcWindowDelta(24, 6);
  const d7d = calcWindowDelta(24 * 7, 24);
  const d30d = calcWindowDelta(24 * 30, 72);

  // Prior 24h growth for acceleration
  let growthAcceleration: number | null = null;
  if (d24h.pct !== null && validCcuSnaps.length >= 3) {
    const snap24 = findSnapshotNearTime(validCcuSnaps, latestTimeMs - 24 * 3600_000, 6 * 3600_000);
    const snap48 = findSnapshotNearTime(validCcuSnaps, latestTimeMs - 48 * 3600_000, 8 * 3600_000);
    if (snap24?.ccu !== null && snap24?.ccu !== undefined && snap48?.ccu && snap48.ccu > 0) {
      const prior24Pct = ((snap24.ccu - snap48.ccu) / snap48.ccu) * 100;
      growthAcceleration = d24h.pct - prior24Pct;
    }
  }

  // Visit & favorites velocity from trusted snapshots
  let estimatedDailyVisitGrowth: number | null = null;
  let estimatedWeeklyVisitGrowth: number | null = null;
  let favoritesGrowth7dPct: number | null = null;

  const visitSnaps = sorted.filter(
    (s) =>
      s.visits !== null &&
      s.collectionStatus !== 'unavailable' &&
      s.collectionStatus !== 'suspect' &&
      s.collectionStatus !== 'partial'
  );
  if (visitSnaps.length >= 2) {
    const newestV = visitSnaps[visitSnaps.length - 1];
    const snap24v = findSnapshotNearTime(visitSnaps, latestTimeMs - 24 * 3600_000, 8 * 3600_000);
    if (snap24v && snap24v.visits !== null && newestV.visits !== null && newestV.id !== snap24v.id) {
      const hours =
        (new Date(newestV.collectedAt).getTime() - new Date(snap24v.collectedAt).getTime()) /
        3600_000;
      if (hours >= 6) {
        estimatedDailyVisitGrowth = Math.max(
          0,
          Math.round(((newestV.visits - snap24v.visits) / hours) * 24)
        );
      }
    }
    const snap7dv = findSnapshotNearTime(
      visitSnaps,
      latestTimeMs - 7 * 24 * 3600_000,
      36 * 3600_000
    );
    if (snap7dv && snap7dv.visits !== null && newestV.visits !== null && newestV.id !== snap7dv.id) {
      const days =
        (new Date(newestV.collectedAt).getTime() - new Date(snap7dv.collectedAt).getTime()) /
        (24 * 3600_000);
      if (days >= 2) {
        estimatedWeeklyVisitGrowth = Math.max(
          0,
          Math.round(((newestV.visits - snap7dv.visits) / days) * 7)
        );
      }
    }
  }

  const favSnaps = sorted.filter(
    (s) =>
      s.favorites !== null &&
      s.favorites > 0 &&
      s.collectionStatus !== 'unavailable' &&
      s.collectionStatus !== 'suspect' &&
      s.collectionStatus !== 'partial'
  );
  if (favSnaps.length >= 2) {
    const newestF = favSnaps[favSnaps.length - 1];
    const snap7df = findSnapshotNearTime(favSnaps, latestTimeMs - 7 * 24 * 3600_000, 36 * 3600_000);
    if (snap7df && snap7df.favorites && newestF.favorites !== null && newestF.id !== snap7df.id) {
      favoritesGrowth7dPct = ((newestF.favorites - snap7df.favorites) / snap7df.favorites) * 100;
    }
  }

  let peakCcu: number | null = latestRawIsSuspect ? latestValid?.ccu ?? null : game.playing;
  let avgCcu: number | null = null;
  let minCcu: number | null = null;
  let ccuVolatility: number | null = null;

  if (validCcuSnaps.length > 0) {
    const values = validCcuSnaps.map((s) => s.ccu as number);
    if (!latestRawIsSuspect && game.playing !== null) values.push(game.playing);
    peakCcu = Math.max(...values);
    minCcu = Math.min(...values);
    const sum = values.reduce((acc, v) => acc + v, 0);
    avgCcu = sum / values.length;
    if (values.length >= 2 && avgCcu > 0) {
      const variance =
        values.reduce((acc, v) => acc + Math.pow(v - (avgCcu as number), 2), 0) / values.length;
      ccuVolatility = (Math.sqrt(variance) / avgCcu) * 100;
    }
  }

  let positiveGrowthPeriods = 0;
  let negativeGrowthPeriods = 0;
  for (let i = 1; i < validCcuSnaps.length; i++) {
    const prev = validCcuSnaps[i - 1].ccu as number;
    const curr = validCcuSnaps[i].ccu as number;
    if (curr > prev) positiveGrowthPeriods++;
    else if (curr < prev) negativeGrowthPeriods++;
  }

  const totalDirectionalPeriods = positiveGrowthPeriods + negativeGrowthPeriods;
  const growthConsistency =
    validCcuSnaps.length >= 3 && totalDirectionalPeriods >= 2
      ? (positiveGrowthPeriods / totalDirectionalPeriods) * 100
      : null;

  let daysTracked = 0;
  let hasDataGaps = sorted.some(
    (s) =>
      s.collectionStatus === 'unavailable' ||
      s.collectionStatus === 'suspect' ||
      s.collectionStatus === 'partial' ||
      s.ccu === null
  );
  if (validCcuSnaps.length >= 2) {
    const firstMs = new Date(validCcuSnaps[0].collectedAt).getTime();
    const lastMs = new Date(validCcuSnaps[validCcuSnaps.length - 1].collectedAt).getTime();
    daysTracked = Math.max(0, Math.round(((lastMs - firstMs) / (24 * 3600_000)) * 10) / 10);
    for (let i = 1; i < validCcuSnaps.length; i++) {
      const gapHours =
        (new Date(validCcuSnaps[i].collectedAt).getTime() -
          new Date(validCcuSnaps[i - 1].collectedAt).getTime()) /
        3600_000;
      if (gapHours > 48) {
        hasDataGaps = true;
        break;
      }
    }
  }

  return {
    likeRatio,
    favoritesToVisitsRatio,
    visitToCcuRatio,
    ccuChange10m: d10m.abs,
    ccuGrowthPct10m: d10m.pct,
    ccuChange30m: d30m.abs,
    ccuGrowthPct30m: d30m.pct,
    ccuChange1h: d1h.abs,
    ccuGrowthPct1h: d1h.pct,
    ccuChange6h: d6h.abs,
    ccuGrowthPct6h: d6h.pct,
    ccuChange24h: d24h.abs,
    ccuGrowthPct24h: d24h.pct,
    ccuChange7d: d7d.abs,
    ccuGrowthPct7d: d7d.pct,
    ccuChange30d: d30d.abs,
    ccuGrowthPct30d: d30d.pct,
    estimatedDailyVisitGrowth,
    estimatedWeeklyVisitGrowth,
    favoritesGrowth7dPct,
    peakCcu,
    avgCcu,
    minCcu,
    ccuVolatility,
    growthConsistency,
    growthAcceleration,
    daysTracked,
    snapshotCount: validCcuSnaps.length,
    positiveGrowthPeriods,
    negativeGrowthPeriods,
    consistencyIntervals: totalDirectionalPeriods,
    dataFreshness: computeDataFreshness(game.lastSyncedAt, nowMs),
    hasDataGaps,
  };
}

export function enrichGame(
  game: GameRecord,
  snapshots: GameSnapshot[],
  nowMs: number = Date.now()
): EnrichedGame {
  return {
    ...game,
    metrics: calculateMetricsForGame(game, snapshots, nowMs),
    snapshots,
  };
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

export interface CatalogTokenCorpus {
  tokenCounts: Map<string, number>;
  totalGames: number;
}

const CONCEPT_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'you',
  'your',
  'are',
  'this',
  'that',
  'from',
  'into',
  'out',
  'off',
  'all',
  'new',
  'upd',
  'update',
  'updates',
  'beta',
  'alpha',
  'test',
  'testing',
  'release',
  'early',
  'access',
  'code',
  'codes',
  'free',
  'game',
  'games',
  'roblox',
  'play',
  'now',
  'join',
  'like',
  'favorite',
  'follow',
  'group',
  'vip',
  'event',
  'part',
  'chapter',
  'season',
  'vol',
  'v1',
  'v2',
  'v3',
  'fix',
  'fixes',
  'bug',
  'bugs',
  'more',
  'just',
  'get',
  'can',
  'has',
  'have',
  'will',
  'use',
  'how',
  'who',
  'what',
  'when',
  'where',
  'why',
  'welcome',
  'hello',
  'guys',
  'friends',
  'server',
  'private',
  'mobile',
  'console',
  'pc',
]);

const CLONE_TEMPLATE_PATTERNS: Array<{ pattern: RegExp; label: string; hardClone: boolean }> = [
  { pattern: /\bsteal\s+(a|an|with|from|all|the)\b/i, label: 'steal-template formula', hardClone: true },
  { pattern: /\bbrainrot\b|\bskibidi\b|\bsigma\b|\brizz\b/i, label: 'meme-trend template', hardClone: true },
  { pattern: /\b99\s+nights?\b/i, label: '99-nights clone formula', hardClone: true },
  { pattern: /\bfree\s+admin\b|\badmin\s+abuse\b/i, label: 'free-admin template', hardClone: true },
  { pattern: /\b(mega|super|ultra)\s+easy\s+obby\b/i, label: 'generic easy obby', hardClone: true },
  { pattern: /\bcart\s+ride\s+into\b/i, label: 'cart-ride template', hardClone: true },
  { pattern: /\b\+1\s+[a-z]+\s+every\s+(sec|second|min|minute)\b/i, label: '+1-per-second formula', hardClone: true },
  { pattern: /\bfind\s+the\s+(markers|buttons|memes|pets|morphs)\b/i, label: 'find-the-items template', hardClone: false },
  { pattern: /\bescape\s+.{1,24}\s+obby\b/i, label: 'escape-obby template', hardClone: false },
  { pattern: /\b(modded|reupload|remake|fangame|fan\s+made|but\s+better)\b/i, label: 'derivative/modded build', hardClone: false },
  { pattern: /\b(block\s+pvp|troll\s+tower|slap\s+tower|aura\s+rng)\b/i, label: 'saturated template mode', hardClone: false },
];

const TWIST_HOOK_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bbut\s+(you|every|if|no|only|it)\b/i, label: 'rule-twist constraint' },
  { pattern: /\bevery\s+(stage|step|death|hit|round|jump|room|kill)\b/i, label: 'escalating mechanic twist' },
  { pattern: /\b(one\s+life|no\s+jumping|without\s+moving|turn\s+into|swap\s+bodies|build\s+your\s+own|draw\s+your)\b/i, label: 'inventive rule hook' },
];

const INVENTIVE_MECHANIC_KEYWORDS = new Set([
  'alchemy',
  'arcade',
  'asymmetric',
  'automate',
  'automation',
  'bakery',
  'ballistic',
  'billiards',
  'blacksmith',
  'breach',
  'card',
  'cards',
  'cartography',
  'chess',
  'circuit',
  'clinic',
  'colony',
  'conveyor',
  'coop',
  'co-op',
  'courtroom',
  'craft',
  'crafting',
  'deck',
  'deckbuilder',
  'delivery',
  'destruction',
  'detective',
  'dimension',
  'dispatch',
  'ecosystem',
  'egg',
  'engineering',
  'extraction',
  'factory',
  'forge',
  'gravity',
  'grid',
  'heist',
  'hex',
  'hybrid',
  'inventory',
  'journalism',
  'lighthouse',
  'logic',
  'mechanism',
  'meltdown',
  'museum',
  'mystery',
  'nuclear',
  'orbit',
  'origami',
  'permadeath',
  'photography',
  'physics',
  'pinball',
  'plots',
  'potion',
  'potions',
  'procedural',
  'program',
  'puzzle',
  'puzzles',
  'ragdoll',
  'reactor',
  'rhythm',
  'roguelike',
  'roguelite',
  'sandbox',
  'sculpture',
  'space',
  'spaceship',
  'stealth',
  'strategy',
  'submarine',
  'surgery',
  'symphony',
  'tactical',
  'terraform',
  'tinier',
  'train',
  'trains',
  'trap',
  'traps',
  'trial',
  'turn-based',
  'voxel',
  'wire',
  'wiring',
]);

const GENERIC_FILLER_KEYWORDS = new Set([
  'simulator',
  'tycoon',
  'obby',
  'tower',
  'rng',
  'pvp',
  'pets',
  'pet',
  'anime',
  'battlegrounds',
  'hangout',
  'roleplay',
  'rp',
  'clicker',
  'slap',
  'troll',
]);

function tokenizeConceptText(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ') // ignore bracketed [UPD] tags
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ');
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t) && !CONCEPT_STOPWORDS.has(t));
  return Array.from(new Set(tokens));
}

export function buildCatalogTokenFrequency(games: EnrichedGame[]): CatalogTokenCorpus {
  const tokenCounts = new Map<string, number>();
  for (const g of games) {
    const tokens = tokenizeConceptText(`${g.name} ${(g.description ?? '').slice(0, 220)}`);
    for (const tok of tokens) {
      tokenCounts.set(tok, (tokenCounts.get(tok) ?? 0) + 1);
    }
  }
  return { tokenCounts, totalGames: games.length };
}

export interface ConceptOriginalityEvaluation {
  originalityScore: number;
  isUniqueConcept: boolean;
  conceptSummary: string;
}

export function scoreConceptOriginality(
  game: GameRecord | EnrichedGame,
  corpus?: CatalogTokenCorpus
): ConceptOriginalityEvaluation {
  const title = game.name ?? '';
  const desc = (game.description ?? '').trim();
  const titleAndLead = `${title} ${desc.slice(0, 280)}`;

  let score = 52;
  const highlights: string[] = [];
  const penalties: string[] = [];
  let hasHardClone = false;

  for (const rule of CLONE_TEMPLATE_PATTERNS) {
    if (rule.pattern.test(titleAndLead)) {
      score -= rule.hardClone ? 40 : 22;
      if (rule.hardClone) hasHardClone = true;
      penalties.push(rule.label);
    }
  }

  const matchedTwists: string[] = [];
  for (const twist of TWIST_HOOK_PATTERNS) {
    if (twist.pattern.test(titleAndLead)) {
      matchedTwists.push(twist.label);
    }
  }
  if (matchedTwists.length > 0) {
    score += 20;
    highlights.push(matchedTwists[0]);
  }

  const titleTokens = tokenizeConceptText(title);
  const allTokens = tokenizeConceptText(titleAndLead);
  const mechanicMatches = allTokens.filter((t) => INVENTIVE_MECHANIC_KEYWORDS.has(t));
  if (mechanicMatches.length > 0) {
    score += Math.min(26, 12 + mechanicMatches.length * 6);
    highlights.push(`mechanic hook (${mechanicMatches.slice(0, 3).join(', ')})`);
  }

  const nonGenericTitleTokens = titleTokens.filter((t) => !GENERIC_FILLER_KEYWORDS.has(t));
  const genericTitleTokens = titleTokens.filter((t) => GENERIC_FILLER_KEYWORDS.has(t));
  if (titleTokens.length > 0 && nonGenericTitleTokens.length === 0) {
    score -= 18;
    penalties.push('generic title keywords only');
  } else if (
    genericTitleTokens.length >= 1 &&
    nonGenericTitleTokens.length <= 1 &&
    mechanicMatches.length === 0 &&
    matchedTwists.length === 0
  ) {
    score -= 10;
  }

  if (corpus && corpus.totalGames >= 10 && nonGenericTitleTokens.length > 0) {
    const rareThreshold = Math.max(2, Math.floor(corpus.totalGames * 0.015));
    const rareTitleTokens = nonGenericTitleTokens.filter(
      (tok) => (corpus.tokenCounts.get(tok) ?? 0) <= rareThreshold
    );
    if (rareTitleTokens.length >= 2) {
      score += 18;
      highlights.push(`distinct premise (${rareTitleTokens.slice(0, 2).join(', ')})`);
    } else if (rareTitleTokens.length === 1) {
      score += 10;
      highlights.push(`uncommon theme (${rareTitleTokens[0]})`);
    }
  } else if (nonGenericTitleTokens.length >= 2 && mechanicMatches.length === 0 && !hasHardClone) {
    // Fallback novelty credit when no catalog corpus is supplied
    score += 8;
    highlights.push('distinct title premise');
  }

  // Substantive non-spammy description explaining gameplay gives modest clarity credit
  const meaningfulDesc = desc.replace(/https?:\/\/\S+/g, '').trim();
  if (meaningfulDesc.length >= 70 && !/^(join|use code|codes?:)/i.test(meaningfulDesc)) {
    score += 6;
  }

  const originalityScore = clamp(Math.round(score));
  const isUniqueConcept = !hasHardClone && originalityScore >= 60;

  let conceptSummary = 'Standard genre framing without clear unique hook.';
  if (penalties.length > 0 && !isUniqueConcept) {
    conceptSummary = `Filtered as ${penalties.join(', ')}.`;
  } else if (highlights.length > 0) {
    const formatted = highlights.join(' + ');
    conceptSummary = `${formatted.charAt(0).toUpperCase()}${formatted.slice(1)}.`;
  } else if (isUniqueConcept) {
    conceptSummary = 'Original premise without saturated clone/template signals.';
  }

  return {
    originalityScore,
    isUniqueConcept,
    conceptSummary,
  };
}

export function buildCcuRankMap(games: EnrichedGame[]): Map<number, number> {
  const ranked = rankActiveLeaders(games, games.length);
  const map = new Map<number, number>();
  ranked.forEach((g, idx) => {
    map.set(g.id, idx + 1);
  });
  return map;
}

export function scoreHiddenGem(
  game: EnrichedGame,
  weights: HiddenGemWeights = DEFAULT_HIDDEN_GEM_WEIGHTS,
  nowMs: number = Date.now(),
  _corpus?: CatalogTokenCorpus,
  ccuRank: number | null = null
): HiddenGemResult {
  const m = game.metrics;
  const reasons: string[] = [];
  const signals: string[] = [];
  const categories: HiddenGemCategory[] = [];

  const visitsPerCcu =
    game.playing !== null && game.playing > 0 && game.visits !== null && game.visits > 0
      ? Math.round((game.visits / game.playing) * 10) / 10
      : null;

  // Data coverage (internal only; never rendered as synthetic "% confidence")
  let confidencePts = 0;
  if (game.playing !== null) confidencePts += 20;
  if (game.visits !== null) confidencePts += 15;
  if (m.likeRatio !== null) confidencePts += 15;
  if (m.snapshotCount >= 3) confidencePts += 20;
  if (m.snapshotCount >= 8) confidencePts += 15;
  if (m.daysTracked >= 5) confidencePts += 15;
  if (m.hasDataGaps) confidencePts = Math.max(25, confidencePts - 10);
  const dataConfidence = clamp(confidencePts);

  const isLimitedData = m.snapshotCount < 3;
  const activeComponents: Array<{ label: string; score: number; weight: number }> = [];

  // 1. Growth sub-score (0-100) using smooth arctan curve to prevent top-end saturation
  let growthScore = 0;
  let hasGrowth = false;
  if (m.ccuGrowthPct7d !== null) {
    growthScore = clamp(50 + (Math.atan(m.ccuGrowthPct7d / 45) / (Math.PI / 2)) * 50);
    hasGrowth = true;
    if (m.ccuGrowthPct7d >= 10) {
      reasons.push(`${formatPercent(m.ccuGrowthPct7d, true)} CCU over 7d`);
    }
  } else if (m.ccuGrowthPct24h !== null) {
    growthScore = clamp(50 + (Math.atan(m.ccuGrowthPct24h / 30) / (Math.PI / 2)) * 50);
    hasGrowth = true;
    if (m.ccuGrowthPct24h >= 8) {
      reasons.push(`${formatPercent(m.ccuGrowthPct24h, true)} CCU over 24h`);
    }
  }
  if (hasGrowth && weights.growth > 0) {
    activeComponents.push({ label: 'CCU growth', score: growthScore, weight: weights.growth });
  }

  // 2. Engagement sub-score (0-100) blending continuous like-ratio curve with log vote depth
  let engagementScore = 0;
  let hasEngagement = false;
  if (m.likeRatio !== null) {
    const totalVotes = (game.likes ?? 0) + (game.dislikes ?? 0);
    const likeCurve = clamp(((m.likeRatio - 50) / 50) * 100);
    const voteDepth =
      totalVotes > 0 ? clamp((Math.log10(totalVotes + 1) / 6) * 100) : 35;
    engagementScore = clamp(likeCurve * 0.8 + voteDepth * 0.2);
    hasEngagement = true;
    if (totalVotes > 0) {
      reasons.push(`${m.likeRatio.toFixed(1)}% like ratio (${formatCompactNumber(totalVotes)} votes)`);
    } else {
      reasons.push(`${m.likeRatio.toFixed(1)}% like ratio`);
    }
  }
  if (m.favoritesGrowth7dPct !== null && m.favoritesGrowth7dPct >= 10) {
    const favCurve = clamp(50 + (Math.atan(m.favoritesGrowth7dPct / 35) / (Math.PI / 2)) * 50);
    engagementScore = clamp(engagementScore * 0.78 + favCurve * 0.22);
    hasEngagement = true;
    reasons.push(`${formatPercent(m.favoritesGrowth7dPct, true)} favorites over 7d`);
  }
  if (hasEngagement && weights.engagement > 0) {
    activeComponents.push({ label: 'Like ratio', score: engagementScore, weight: weights.engagement });
  }

  // 3. Consistency sub-score (0-100) — dropped entirely when < 3 trusted snapshots exist
  let consistencyScore = 0;
  if (!isLimitedData && m.growthConsistency !== null) {
    consistencyScore = clamp(m.growthConsistency);
    if (weights.consistency > 0) {
      activeComponents.push({ label: 'Consistency', score: consistencyScore, weight: weights.consistency });
    }
    if (m.positiveGrowthPeriods >= 2 && m.growthConsistency >= 55) {
      reasons.push(
        `${pluralize(m.positiveGrowthPeriods, 'positive interval')} (${m.growthConsistency.toFixed(0)}% consistency)`
      );
    }
  }

  // 4. CCU-to-visits efficiency score (0-100) using smooth log-scale from 10:1 (100) to 100,000:1 (0)
  let ccuToVisitsScore = 0;
  if (visitsPerCcu !== null && game.playing !== null && game.visits !== null) {
    const logRatio = Math.log10(Math.max(10, visitsPerCcu));
    ccuToVisitsScore = clamp(((5 - logRatio) / 4) * 100);
    if (weights.ccuToVisits > 0) {
      activeComponents.push({ label: 'Visits/CCU', score: ccuToVisitsScore, weight: weights.ccuToVisits });
    }
    reasons.unshift(
      `${formatVisitsPerCcu(game.visits, game.playing)} visits/CCU (${formatCompactNumber(game.playing)} CCU, ${formatCompactNumber(game.visits)} visits)`
    );
  }

  // 5. Recent update recency score (0-100) using continuous exponential decay
  let recentActivityScore = 0;
  if (game.updatedAt) {
    const daysSinceUpdate = Math.max(0, (nowMs - new Date(game.updatedAt).getTime()) / (24 * 3600_000));
    recentActivityScore = clamp(100 * Math.exp(-daysSinceUpdate / 28));
    if (weights.recentActivity > 0) {
      activeComponents.push({ label: 'Update recency', score: recentActivityScore, weight: weights.recentActivity });
    }
    if (daysSinceUpdate <= 30) {
      const roundedDays = Math.max(1, Math.round(daysSinceUpdate));
      reasons.push(`Updated ${pluralize(roundedDays, 'day')} ago`);
    }
  }

  // 6. Historical peak retention score (0-100, only when 2+ trusted snapshots establish a real peak)
  let historicalScore = 0;
  if (m.snapshotCount >= 2 && m.peakCcu !== null && game.playing !== null && m.peakCcu > 0) {
    const ratio = game.playing / m.peakCcu;
    historicalScore = clamp(ratio * 100);
    if (weights.historical > 0) {
      activeComponents.push({ label: 'Peak retention', score: historicalScore, weight: weights.historical });
    }
  }

  // Re-normalize active weights to 100% so missing optional series never require synthetic confidence multipliers
  const activeWeightSum = activeComponents.reduce((acc, c) => acc + c.weight, 0);
  const rawWeighted =
    activeWeightSum > 0
      ? activeComponents.reduce((acc, c) => acc + c.score * (c.weight / activeWeightSum), 0)
      : 0;
  const overallScore = Math.round(rawWeighted * 10) / 10;

  // Build transparent hover formula summing to 100%
  const rawPcts = activeComponents.map((c) =>
    activeWeightSum > 0 ? (c.weight / activeWeightSum) * 100 : 0
  );
  const floorPcts = rawPcts.map((p) => Math.floor(p));
  let pctRem = activeComponents.length > 0 ? 100 - floorPcts.reduce((a, b) => a + b, 0) : 0;
  if (pctRem > 0) {
    const order = rawPcts
      .map((p, i) => ({ i, frac: p - floorPcts[i] }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; k < pctRem && k < order.length; k++) {
      floorPcts[order[k].i] += 1;
    }
  }
  const formulaTerms = activeComponents.map(
    (c, idx) => `${floorPcts[idx]}% ${c.label} (${Math.round(c.score)})`
  );
  const scoreFormula =
    formulaTerms.length > 0
      ? `Score ${overallScore.toFixed(1)} = ${formulaTerms.join(' + ')} (weights sum to 100%${
          isLimitedData ? ' · consistency omitted until 3+ snapshots' : ''
        })`
      : 'Insufficient numeric inputs to compute score';

  if (ccuRank !== null && game.playing !== null) {
    reasons.push(`CCU rank #${ccuRank.toLocaleString('en-US')} (${formatCompactNumber(game.playing)} active)`);
  }

  // Category classification based strictly on observed metrics
  const ccu = game.playing ?? 0;
  const visits = game.visits ?? Infinity;

  if (game.playing !== null && game.visits !== null && visits < 25_000_000 && (ccu >= 250 || (m.likeRatio ?? 0) >= 82)) {
    categories.push('Underrated Games');
  }
  if (m.ccuGrowthPct7d !== null && m.ccuGrowthPct7d >= 20) {
    categories.push('Rising Stars');
    signals.push(`${formatPercent(m.ccuGrowthPct7d, true)} 7d`);
  }
  if (game.playing !== null && ccu >= 100 && ccu <= 2500 && (m.likeRatio ?? 0) >= 80) {
    categories.push('Small but Strong');
    signals.push(`${formatCompactNumber(ccu)} CCU · ${m.likeRatio?.toFixed(0)}% like`);
  }
  if (m.growthAcceleration !== null && m.growthAcceleration >= 10 && (m.ccuGrowthPct24h ?? 0) >= 12) {
    categories.push('Breakout Potential');
    signals.push(`${formatPercent(m.ccuGrowthPct24h, true)} 24h`);
  }
  if (game.playing !== null && game.visits !== null && game.visits > 0 && (game.playing / game.visits) * 1_000_000 >= 220) {
    categories.push('High CCU, Low Visits');
    if (visitsPerCcu !== null) {
      signals.push(`${formatVisitsPerCcu(game.visits, game.playing)} visits/CCU`);
    }
  }
  const daysSinceDiscovered = (nowMs - new Date(game.firstDiscoveredAt).getTime()) / (24 * 3600_000);
  if (daysSinceDiscovered <= 7) {
    categories.push('Recently Discovered');
  }
  if (
    m.ccuGrowthPct7d !== null &&
    m.ccuGrowthPct7d >= 15 &&
    m.peakCcu !== null &&
    game.playing !== null &&
    game.playing < m.peakCcu * 0.75 &&
    (m.ccuGrowthPct30d ?? 0) < m.ccuGrowthPct7d
  ) {
    categories.push('Returning Hits');
  }
  if (m.snapshotCount >= 2 && m.peakCcu !== null && game.playing !== null && m.peakCcu >= 3000 && game.playing <= m.peakCcu * 0.35) {
    categories.push('Sleeping Giants');
  }

  if (reasons.length === 0) {
    reasons.push(`${pluralize(m.snapshotCount, 'snapshot')} recorded`);
  }

  return {
    game,
    overallScore,
    growthScore: Math.round(growthScore),
    engagementScore: Math.round(engagementScore),
    consistencyScore: Math.round(consistencyScore),
    ccuToVisitsScore: Math.round(ccuToVisitsScore),
    recentActivityScore: Math.round(recentActivityScore),
    historicalScore: Math.round(historicalScore),
    scoreFormula,
    dataConfidence,
    isLimitedData,
    visitsPerCcu,
    ccuRank,
    originalityScore: 0,
    isUniqueConcept: false,
    conceptSummary: '',
    categories,
    signals,
    reasons: reasons.slice(0, 5),
  };
}

export function getFieldValue(game: EnrichedGame, field: MetricFieldKey): string | number | null {
  switch (field) {
    case 'playing':
      return game.playing;
    case 'peakCcu':
      return game.metrics.peakCcu;
    case 'avgCcu':
      return game.metrics.avgCcu;
    case 'minCcu':
      return game.metrics.minCcu;
    case 'ccuChange24h':
      return game.metrics.ccuChange24h;
    case 'ccuGrowthPct24h':
      return game.metrics.ccuGrowthPct24h;
    case 'ccuGrowthPct7d':
      return game.metrics.ccuGrowthPct7d;
    case 'ccuGrowthPct30d':
      return game.metrics.ccuGrowthPct30d;
    case 'visits':
      return game.visits;
    case 'visitToCcuRatio':
      return game.metrics.visitToCcuRatio;
    case 'estimatedDailyVisitGrowth':
      return game.metrics.estimatedDailyVisitGrowth;
    case 'estimatedWeeklyVisitGrowth':
      return game.metrics.estimatedWeeklyVisitGrowth;
    case 'favorites':
      return game.favorites;
    case 'likes':
      return game.likes;
    case 'likeRatio':
      return game.metrics.likeRatio;
    case 'favoritesToVisitsRatio':
      return game.metrics.favoritesToVisitsRatio;
    case 'ccuVolatility':
      return game.metrics.ccuVolatility;
    case 'growthConsistency':
      return game.metrics.growthConsistency;
    case 'daysTracked':
      return game.metrics.daysTracked;
    case 'positiveGrowthPeriods':
      return game.metrics.positiveGrowthPeriods;
    case 'negativeGrowthPeriods':
      return game.metrics.negativeGrowthPeriods;
    case 'maxPlayers':
      return game.maxPlayers;
    case 'genre':
      return game.genre;
    case 'creatorName':
      return game.creatorName;
    case 'creatorType':
      return game.creatorType;
    case 'name':
      return game.name;
    case 'description':
      return game.description;
    case 'createdAt':
      return game.createdAt ? new Date(game.createdAt).getTime() : null;
    case 'updatedAt':
      return game.updatedAt ? new Date(game.updatedAt).getTime() : null;
    default:
      return null;
  }
}

export function evaluateCondition(game: EnrichedGame, cond: FilterCondition): boolean {
  const rawVal = getFieldValue(game, cond.field);
  const isAvailable = rawVal !== null && rawVal !== undefined && rawVal !== '';

  let result = false;
  if (cond.operator === 'is_available') {
    result = isAvailable;
  } else if (cond.operator === 'is_unavailable') {
    result = !isAvailable;
  } else if (!isAvailable) {
    // Missing values never silently pass numeric/string comparisons as 0
    result = false;
  } else if (typeof rawVal === 'number') {
    const target = Number(cond.value);
    const targetTo = cond.valueTo !== undefined && cond.valueTo !== '' ? Number(cond.valueTo) : NaN;
    if (Number.isNaN(target)) {
      result = true;
    } else {
      switch (cond.operator) {
        case 'eq':
          result = rawVal === target;
          break;
        case 'neq':
          result = rawVal !== target;
          break;
        case 'gt':
          result = rawVal > target;
          break;
        case 'lt':
          result = rawVal < target;
          break;
        case 'gte':
          result = rawVal >= target;
          break;
        case 'lte':
          result = rawVal <= target;
          break;
        case 'between':
          result = !Number.isNaN(targetTo) ? rawVal >= target && rawVal <= targetTo : rawVal >= target;
          break;
        case 'not_between':
          result = !Number.isNaN(targetTo) ? rawVal < target || rawVal > targetTo : rawVal < target;
          break;
        case 'contains':
          result = String(rawVal).includes(cond.value);
          break;
        case 'not_contains':
          result = !String(rawVal).includes(cond.value);
          break;
      }
    }
  } else {
    const strVal = String(rawVal).toLowerCase();
    const targetStr = cond.value.trim().toLowerCase();
    if (!targetStr) {
      result = true;
    } else {
      switch (cond.operator) {
        case 'eq':
          result = strVal === targetStr;
          break;
        case 'neq':
          result = strVal !== targetStr;
          break;
        case 'contains':
          result = strVal.includes(targetStr);
          break;
        case 'not_contains':
          result = !strVal.includes(targetStr);
          break;
        default:
          result = false;
      }
    }
  }

  return cond.negate ? !result : result;
}

export function evaluateFilterGroup(game: EnrichedGame, group: FilterGroup): boolean {
  if (group.children.length === 0) return true;
  const evalChild = (child: FilterCondition | FilterGroup): boolean =>
    child.type === 'group' ? evaluateFilterGroup(game, child) : evaluateCondition(game, child);

  const raw =
    group.logic === 'AND' ? group.children.every(evalChild) : group.children.some(evalChild);
  return group.negate ? !raw : raw;
}

export function sortEnrichedGames(games: EnrichedGame[], rules: SortRule[]): EnrichedGame[] {
  if (rules.length === 0) return [...games];
  return [...games].sort((a, b) => {
    for (const rule of rules) {
      const av = getFieldValue(a, rule.field);
      const bv = getFieldValue(b, rule.field);
      if (av === null && bv === null) continue;
      if (av === null) return 1; // Always push unavailable values to the bottom
      if (bv === null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        if (av !== bv) return rule.direction === 'asc' ? av - bv : bv - av;
      } else {
        const cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return rule.direction === 'asc' ? cmp : -cmp;
      }
    }
    return 0;
  });
}

export interface TrendingEntry {
  game: EnrichedGame;
  deltaAbs: number | null;
  growthPct: number | null;
  score: number;
  observationSupported: boolean;
}

export const TRENDING_WINDOW_ORDER: TrendingWindow[] = [
  '10m',
  '30m',
  '1h',
  '6h',
  '24h',
  '7d',
  '30d',
];

export const TRENDING_WINDOW_MS: Record<TrendingWindow, number> = {
  '10m': 10 * 60_000,
  '30m': 30 * 60_000,
  '1h': 60 * 60_000,
  '6h': 6 * 3600_000,
  '24h': 24 * 3600_000,
  '7d': 7 * 24 * 3600_000,
  '30d': 30 * 24 * 3600_000,
};

export function formatDurationCompact(ms: number): string {
  const safeMs = Math.max(0, ms);
  const mins = Math.max(1, Math.round(safeMs / 60_000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export function formatUnlockTime(
  unlockAtIso: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!unlockAtIso) return null;
  const unlockDate = new Date(unlockAtIso);
  if (Number.isNaN(unlockDate.getTime())) return null;
  const nowDate = new Date(nowMs);
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfUnlockDay = new Date(
    unlockDate.getFullYear(),
    unlockDate.getMonth(),
    unlockDate.getDate()
  ).getTime();
  const dayDiff = Math.round((startOfUnlockDay - startOfToday) / (24 * 3600_000));
  const timeStr = unlockDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (dayDiff <= 0) return `today at ${timeStr}`;
  if (dayDiff === 1) return `tomorrow at ${timeStr}`;
  const dateStr = unlockDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${dateStr} at ${timeStr}`;
}

export function formatTrendingWindowShort(window: TrendingWindow): string {
  switch (window) {
    case '10m':
      return '10 min';
    case '30m':
      return '30 min';
    case '1h':
      return '1h';
    case '6h':
      return '6h';
    case '24h':
      return '24h';
    case '7d':
      return '7d';
    case '30d':
      return '30d';
  }
}

export function rankTrendingGames(
  games: EnrichedGame[],
  category: TrendingCategory,
  window: TrendingWindow,
  nowMs: number = Date.now(),
  minCcu: number = 1000
): TrendingEntry[] {
  const getWindowMetrics = (g: EnrichedGame) => {
    switch (window) {
      case '10m':
        return { abs: g.metrics.ccuChange10m, pct: g.metrics.ccuGrowthPct10m };
      case '30m':
        return { abs: g.metrics.ccuChange30m, pct: g.metrics.ccuGrowthPct30m };
      case '1h':
        return { abs: g.metrics.ccuChange1h, pct: g.metrics.ccuGrowthPct1h };
      case '6h':
        return { abs: g.metrics.ccuChange6h, pct: g.metrics.ccuGrowthPct6h };
      case '24h':
        return { abs: g.metrics.ccuChange24h, pct: g.metrics.ccuGrowthPct24h };
      case '7d':
        return { abs: g.metrics.ccuChange7d, pct: g.metrics.ccuGrowthPct7d };
      case '30d':
        return { abs: g.metrics.ccuChange30d, pct: g.metrics.ccuGrowthPct30d };
    }
  };

  const entries: TrendingEntry[] = [];
  for (const g of games) {
    if (minCcu > 0 && (g.playing ?? 0) < minCcu) continue;

    const { abs, pct } = getWindowMetrics(g);
    const hasObs = category === 'Highest CCU' ? g.playing !== null : abs !== null && pct !== null;
    if (!hasObs) continue;

    if (category === 'New Trending Games') {
      const daysOld = g.createdAt
        ? (nowMs - new Date(g.createdAt).getTime()) / (24 * 3600_000)
        : 999;
      if (daysOld > 180 || (pct ?? 0) <= 0) continue;
    }
    if (category === 'Rising Small Games') {
      if ((g.playing ?? 0) > 5000 || (pct ?? 0) <= 5) continue;
    }
    if (category === 'Returning Popular Games') {
      if (
        (pct ?? 0) <= 5 ||
        g.metrics.peakCcu === null ||
        (g.playing ?? 0) >= g.metrics.peakCcu * 0.85
      ) {
        continue;
      }
    }
    if (category === 'Most Consistent Growth') {
      if (g.metrics.snapshotCount < 3 || (g.metrics.growthConsistency ?? 0) < 55 || (pct ?? 0) <= 0) {
        continue;
      }
    }

    let score = 0;
    // Scale log absolute CCU gain up to ~300K so large games with real player surges compete fairly
    const normAbsScore = clamp((Math.log10(Math.max(0, abs ?? 0) + 1) / 5.5) * 100);
    const normPct = clamp(Math.max(0, pct ?? 0));
    const consistency = clamp(g.metrics.growthConsistency ?? 50);
    const accel = clamp(Math.max(0, g.metrics.growthAcceleration ?? 0));
    const peakScale = clamp((Math.log10((g.metrics.peakCcu ?? 1) + 1) / 6) * 100);

    // Every composite formula uses explicit weights summing to 100%
    switch (category) {
      case 'Trending Now':
        // 35% CCU growth % + 30% log-scaled absolute CCU gain + 20% snapshot consistency + 15% acceleration = 100%
        score = normPct * 0.35 + normAbsScore * 0.3 + consistency * 0.2 + accel * 0.15;
        break;
      case 'Fastest Growing':
        // Blend 75% percentage growth + 25% absolute CCU gain so large movers with real surges can rank
        score = (pct ?? -999) >= 0 ? normPct * 0.75 + normAbsScore * 0.25 : pct ?? -999;
        break;
      case 'Biggest CCU Increase':
        score = abs ?? -999999;
        break;
      case 'Highest CCU':
        score = g.playing ?? -1;
        break;
      case 'New Trending Games':
        // 60% CCU growth % + 40% log-scaled CCU gain = 100%
        score = normPct * 0.6 + normAbsScore * 0.4;
        break;
      case 'Rising Small Games':
        // 70% CCU growth % + 30% snapshot consistency = 100%
        score = normPct * 0.7 + consistency * 0.3;
        break;
      case 'Returning Popular Games':
        // 60% CCU growth % + 40% historical peak scale = 100%
        score = normPct * 0.6 + peakScale * 0.4;
        break;
      case 'Most Consistent Growth':
        // 70% snapshot consistency + 30% CCU growth % = 100%
        score = consistency * 0.7 + normPct * 0.3;
        break;
    }

    entries.push({
      game: g,
      deltaAbs: abs,
      growthPct: pct,
      score: Math.round(score * 10) / 10,
      observationSupported: true,
    });
  }

  return entries.sort((a, b) => b.score - a.score);
}

export interface ResolvedTrendingWindow {
  requestedWindow: TrendingWindow;
  effectiveWindow: TrendingWindow;
  didFallback: boolean;
  entries: TrendingEntry[];
  availableWindows: TrendingWindow[];
  unlockInLabel: string | null;
  unlockAtIso: string | null;
}

export function resolveTrendingWindow(
  games: EnrichedGame[],
  category: TrendingCategory,
  requestedWindow: TrendingWindow,
  nowMs: number = Date.now(),
  minCcu: number = 1000
): ResolvedTrendingWindow {
  const availableWindows: TrendingWindow[] = [];
  const entriesByWindow = new Map<TrendingWindow, TrendingEntry[]>();

  for (const w of TRENDING_WINDOW_ORDER) {
    const list = rankTrendingGames(games, category, w, nowMs, minCcu);
    entriesByWindow.set(w, list);
    if (list.length > 0) availableWindows.push(w);
  }

  const requestedEntries = entriesByWindow.get(requestedWindow) ?? [];
  if (requestedEntries.length > 0 || category === 'Highest CCU') {
    return {
      requestedWindow,
      effectiveWindow: requestedWindow,
      didFallback: false,
      entries: requestedEntries,
      availableWindows,
      unlockInLabel: null,
      unlockAtIso: null,
    };
  }

  // Compute earliest valid trusted snapshot timestamp to tell scouts when the requested window unlocks
  let earliestMs = Infinity;
  for (const g of games) {
    for (const s of g.snapshots ?? []) {
      if (!isTrustedSnapshot(s)) continue;
      const t = new Date(s.collectedAt).getTime();
      if (Number.isFinite(t) && t < earliestMs) earliestMs = t;
    }
  }
  const baseMs = Number.isFinite(earliestMs) ? earliestMs : nowMs;
  const unlockAtMs = baseMs + TRENDING_WINDOW_MS[requestedWindow];
  const remainingMs = Math.max(60_000, unlockAtMs - nowMs);
  const unlockInLabel = formatDurationCompact(remainingMs);
  const unlockAtIso = new Date(unlockAtMs).toISOString();

  // Auto-select the shortest window that DOES have qualifying data
  const shortestWithData = availableWindows[0] ?? requestedWindow;
  const didFallback = shortestWithData !== requestedWindow && availableWindows.length > 0;

  return {
    requestedWindow,
    effectiveWindow: shortestWithData,
    didFallback,
    entries: entriesByWindow.get(shortestWithData) ?? [],
    availableWindows,
    unlockInLabel,
    unlockAtIso,
  };
}

export function buildCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const escape = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
}

export function formatRelativeUpdated(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!iso) return 'Not synced';
  const parsed = new Date(iso).getTime();
  if (!Number.isFinite(parsed)) return 'Not synced';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatVisitsPerCcu(
  visits: number | null | undefined,
  ccu: number | null | undefined
): string | null {
  if (visits === null || visits === undefined || ccu === null || ccu === undefined || ccu <= 0) {
    return null;
  }
  const ratio = visits / ccu;
  if (!Number.isFinite(ratio) || ratio < 0) return null;
  if (ratio >= 1_000_000) return `${(ratio / 1_000_000).toFixed(2)}M:1`;
  if (ratio >= 10_000) return `${(ratio / 1000).toFixed(1)}K:1`;
  if (ratio >= 1_000) return `${(ratio / 1000).toFixed(2)}K:1`;
  if (ratio >= 10) return `${Math.round(ratio).toLocaleString('en-US')}:1`;
  return `${ratio.toFixed(1)}:1`;
}

export function getLatestSyncIso(games: EnrichedGame[]): string | null {
  let latestMs = -1;
  let latestIso: string | null = null;
  for (const g of games) {
    const candidate = g.lastSyncedAt ?? g.snapshots?.[g.snapshots.length - 1]?.collectedAt ?? null;
    if (!candidate) continue;
    const ms = new Date(candidate).getTime();
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = candidate;
    }
  }
  return latestIso;
}

export interface HonestTimelinePoint {
  timestampMs: number;
  label: string;
  fullTimestamp: string;
  totalCcu: number | null;
  gamesReporting: number;
  addedGamesCount: number;
  totalCatalogAtPoint: number;
  isGap: boolean;
}

export interface HonestCcuTimeline {
  points: HonestTimelinePoint[];
  hasMultiPointHistory: boolean;
  earliestAt: string | null;
  latestAt: string | null;
  gapCount: number;
  totalSnapshots: number;
  cohortSize: number;
  totalAddedGames: number;
}

export interface SameGamesCohortDelta {
  pct: number;
  abs: number;
  cohortCount: number;
  windowLabel: string;
  baselineCcu: number;
  currentCcu: number;
}

/**
 * Computes an apples-to-apples CCU delta strictly across games that have trusted
 * snapshots at BOTH the target lookback window and the latest reading.
 * Adding newly discovered games never distorts this delta.
 */
export function calculateSameGamesCcuDelta(
  games: EnrichedGame[],
  nowMs: number = Date.now()
): SameGamesCohortDelta | null {
  const candidates: Array<{
    windowLabel: string;
    targetHours: number;
    toleranceHours: number;
  }> = [
    { windowLabel: '1h', targetHours: 1, toleranceHours: 0.75 },
    { windowLabel: '30 min', targetHours: 0.5, toleranceHours: 0.25 },
    { windowLabel: '10 min', targetHours: 10 / 60, toleranceHours: 6 / 60 },
  ];

  // Determine the latest trusted snapshot timestamp across the catalog
  let latestCatalogMs = 0;
  for (const g of games) {
    for (const s of g.snapshots ?? []) {
      if (!isTrustedSnapshot(s)) continue;
      const t = new Date(s.collectedAt).getTime();
      if (Number.isFinite(t) && t > latestCatalogMs) latestCatalogMs = t;
    }
  }
  const refNowMs = latestCatalogMs > 0 ? latestCatalogMs : nowMs;

  for (const win of candidates) {
    const targetMs = refNowMs - win.targetHours * 3600_000;
    const toleranceMs = win.toleranceHours * 3600_000;
    let baselineCcu = 0;
    let currentCcu = 0;
    let cohortCount = 0;

    for (const g of games) {
      const trusted = (g.snapshots ?? [])
        .filter((s) => isTrustedSnapshot(s))
        .sort((a, b) => new Date(a.collectedAt).getTime() - new Date(b.collectedAt).getTime());
      if (trusted.length < 2) continue;
      const latestSnap = trusted[trusted.length - 1];
      const baseSnap = findSnapshotNearTime(trusted, targetMs, toleranceMs);
      if (
        !baseSnap ||
        baseSnap.ccu === null ||
        latestSnap.ccu === null ||
        baseSnap.collectedAt === latestSnap.collectedAt
      ) {
        continue;
      }
      baselineCcu += baseSnap.ccu;
      currentCcu += latestSnap.ccu;
      cohortCount += 1;
    }

    if (cohortCount > 0 && baselineCcu > 0) {
      const abs = currentCcu - baselineCcu;
      const pct = (abs / baselineCcu) * 100;
      return {
        pct,
        abs,
        cohortCount,
        windowLabel: win.windowLabel,
        baselineCcu,
        currentCcu,
      };
    }
  }

  return null;
}

export function buildHonestCcuTimeline(
  games: EnrichedGame[],
  nowMs: number = Date.now()
): HonestCcuTimeline {
  const rawPoints: Array<{ timeMs: number; gameId: number; ccu: number }> = [];

  for (const g of games) {
    const snaps = g.snapshots ?? [];
    for (const s of snaps) {
      if (!isTrustedSnapshot(s)) continue;
      const t = new Date(s.collectedAt).getTime();
      if (!Number.isFinite(t)) continue;
      rawPoints.push({ timeMs: t, gameId: g.id, ccu: s.ccu as number });
    }
  }

  if (rawPoints.length === 0) {
    return {
      points: [],
      hasMultiPointHistory: false,
      earliestAt: null,
      latestAt: null,
      gapCount: 0,
      totalSnapshots: 0,
      cohortSize: 0,
      totalAddedGames: 0,
    };
  }

  rawPoints.sort((a, b) => a.timeMs - b.timeMs);
  const earliestMs = rawPoints[0].timeMs;
  const latestMs = rawPoints[rawPoints.length - 1].timeMs;
  const spanMs = Math.max(0, latestMs - earliestMs);

  // Pick bucket size proportional to real observed history span so we never pad empty past days
  let bucketMs: number;
  if (spanMs <= 6 * 3600_000) {
    bucketMs = 15 * 60_000; // 15-minute buckets for short live sessions
  } else if (spanMs <= 72 * 3600_000) {
    bucketMs = 3600_000; // Hourly buckets up to 3 days
  } else if (spanMs <= 14 * 24 * 3600_000) {
    bucketMs = 6 * 3600_000; // 6-hour buckets up to 14 days
  } else {
    bucketMs = 24 * 3600_000; // Daily buckets for 14d+ spans
  }

  // Group per bucket keeping latest trusted observation per game within that bucket
  const buckets = new Map<number, Map<number, number>>();
  for (const pt of rawPoints) {
    const bucketKey = Math.floor(pt.timeMs / bucketMs) * bucketMs;
    let gameMap = buckets.get(bucketKey);
    if (!gameMap) {
      gameMap = new Map<number, number>();
      buckets.set(bucketKey, gameMap);
    }
    gameMap.set(pt.gameId, pt.ccu);
  }

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);

  // Fixed baseline cohort: games present at the start of the window
  const initialBucketMap = buckets.get(sortedKeys[0])!;
  const cohortGameIds = new Set<number>(initialBucketMap.keys());
  const seenGameIds = new Set<number>(initialBucketMap.keys());

  const formatBucketLabel = (ms: number): string => {
    const d = new Date(ms);
    if (spanMs <= 48 * 3600_000) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  const points: HonestTimelinePoint[] = [];
  let gapCount = 0;
  let totalAddedGames = 0;

  for (let i = 0; i < sortedKeys.length; i++) {
    const key = sortedKeys[i];
    if (i > 0) {
      const prevKey = sortedKeys[i - 1];
      const skippedBuckets = Math.round((key - prevKey) / bucketMs) - 1;
      // Explicitly surface multi-bucket data gaps instead of drawing misleading straight bridges
      if (skippedBuckets >= 2) {
        const gapMidMs = prevKey + Math.floor((key - prevKey) / 2);
        gapCount += 1;
        points.push({
          timestampMs: gapMidMs,
          label: `${formatBucketLabel(gapMidMs)} (gap)`,
          fullTimestamp: new Date(gapMidMs).toLocaleString(),
          totalCcu: null,
          gamesReporting: 0,
          addedGamesCount: 0,
          totalCatalogAtPoint: seenGameIds.size,
          isGap: true,
        });
      }
    }

    const gameMap = buckets.get(key)!;
    let addedHere = 0;
    if (i > 0) {
      for (const gid of gameMap.keys()) {
        if (!seenGameIds.has(gid)) {
          seenGameIds.add(gid);
          addedHere += 1;
        }
      }
      totalAddedGames += addedHere;
    }

    // Sum strictly across the fixed starting cohort so newly discovered games never fake growth
    let sumCohortCcu = 0;
    let cohortReporting = 0;
    for (const [gid, ccuVal] of gameMap.entries()) {
      if (cohortGameIds.has(gid)) {
        sumCohortCcu += ccuVal;
        cohortReporting += 1;
      }
    }

    points.push({
      timestampMs: key,
      label: formatBucketLabel(key),
      fullTimestamp: new Date(key).toLocaleString(),
      totalCcu: cohortReporting > 0 ? sumCohortCcu : null,
      gamesReporting: cohortReporting,
      addedGamesCount: addedHere,
      totalCatalogAtPoint: seenGameIds.size,
      isGap: cohortReporting === 0,
    });
  }

  const realPointCount = points.filter((p) => !p.isGap).length;

  return {
    points,
    hasMultiPointHistory: realPointCount >= 2,
    earliestAt: new Date(earliestMs).toISOString(),
    latestAt: new Date(Math.min(latestMs, nowMs)).toISOString(),
    gapCount,
    totalSnapshots: rawPoints.length,
    cohortSize: cohortGameIds.size,
    totalAddedGames,
  };
}

export interface ReconciledIndexMetrics {
  totalIndexed: number;
  totalCcu: number;
  totalVisits: number;
  avgLikeRatio: number | null;
  withMultiPointHistory: number;
  with24hBaseline: number;
  with7dBaseline: number;
  gaining24h: number;
  losing24h: number;
  trendingCount: number;
  latestSyncIso: string | null;
  missingHistoryReason: string;
  unlock24hAtIso: string | null;
  unlock24hLabel: string | null;
}

export function reconcileIndexMetrics(
  games: EnrichedGame[],
  nextPollMinutes: number = 10,
  nowMs: number = Date.now()
): ReconciledIndexMetrics {
  const totalIndexed = games.length;
  let totalCcu = 0;
  let totalVisits = 0;
  let likeSum = 0;
  let likeCount = 0;
  let withMultiPointHistory = 0;
  let with24hBaseline = 0;
  let with7dBaseline = 0;
  let gaining24h = 0;
  let losing24h = 0;
  let trendingCount = 0;
  let earliestTrustedMs = Infinity;

  for (const g of games) {
    if (g.playing !== null) totalCcu += g.playing;
    if (g.visits !== null) totalVisits += g.visits;
    if (g.metrics.likeRatio !== null) {
      likeSum += g.metrics.likeRatio;
      likeCount++;
    }
    if (g.metrics.snapshotCount >= 2) withMultiPointHistory++;
    if (g.metrics.ccuGrowthPct24h !== null) {
      with24hBaseline++;
      if (g.metrics.ccuGrowthPct24h > 0) gaining24h++;
      else if (g.metrics.ccuGrowthPct24h < 0) losing24h++;
      if (g.metrics.ccuGrowthPct24h >= 10) trendingCount++;
    }
    if (g.metrics.ccuGrowthPct7d !== null) with7dBaseline++;
    for (const s of g.snapshots ?? []) {
      if (!isTrustedSnapshot(s)) continue;
      const t = new Date(s.collectedAt).getTime();
      if (Number.isFinite(t) && t < earliestTrustedMs) earliestTrustedMs = t;
    }
  }

  const unlock24hAtIso = Number.isFinite(earliestTrustedMs)
    ? new Date(earliestTrustedMs + 24 * 3600_000).toISOString()
    : null;
  const unlock24hLabel = formatUnlockTime(unlock24hAtIso, nowMs);

  const missingHistoryReason =
    with24hBaseline > 0
      ? `${formatExactNumber(with24hBaseline)} of ${formatExactNumber(totalIndexed)} with 24h baseline`
      : unlock24hLabel
      ? `24h window unlocks ${unlock24hLabel}`
      : `Needs 2+ snapshots · next poll in ${nextPollMinutes}m`;

  return {
    totalIndexed,
    totalCcu,
    totalVisits,
    avgLikeRatio: likeCount > 0 ? likeSum / likeCount : null,
    withMultiPointHistory,
    with24hBaseline,
    with7dBaseline,
    gaining24h,
    losing24h,
    trendingCount,
    latestSyncIso: getLatestSyncIso(games),
    missingHistoryReason,
    unlock24hAtIso,
    unlock24hLabel,
  };
}

/**
 * Ranks Active Leaders by current CCU across the full index without pre-filtering.
 * Guarantees top row equals max(playing) whenever at least one game has a finite CCU reading.
 */
export function rankActiveLeaders(games: EnrichedGame[], limit = 8): EnrichedGame[] {
  return [...games]
    .sort((a, b) => {
      const aPlaying =
        typeof a.playing === 'number' && Number.isFinite(a.playing) ? a.playing : -Infinity;
      const bPlaying =
        typeof b.playing === 'number' && Number.isFinite(b.playing) ? b.playing : -Infinity;
      if (bPlaying !== aPlaying) return bPlaying - aPlaying;

      const aVisits =
        typeof a.visits === 'number' && Number.isFinite(a.visits) ? a.visits : -Infinity;
      const bVisits =
        typeof b.visits === 'number' && Number.isFinite(b.visits) ? b.visits : -Infinity;
      if (bVisits !== aVisits) return bVisits - aVisits;

      return a.universeId - b.universeId;
    })
    .slice(0, Math.max(0, limit));
}

export interface GenreShareRow {
  genre: string;
  ccu: number;
  count: number;
  sharePct: number;
  barPct: number;
  isOther?: boolean;
  isUnclassified?: boolean;
}

const UNCLASSIFIED_GENRE_NAMES = new Set([
  '',
  'all',
  'none',
  'other',
  'uncategorized',
  'unclassified',
  'other / unclassified',
  'unknown',
  'n/a',
  'utility & other',
  'building',
]);

export const CANONICAL_GENRES: string[] = [
  'Simulation',
  'RPG',
  'Roleplay & Avatar Sim',
  'Action',
  'Obby & Platformer',
  'Tycoon',
  'Horror',
  'Survival',
  'Shooter',
  'Tower Defense',
  'Strategy',
  'Sports & Racing',
  'Adventure',
  'Puzzle & Party',
];

export function isUnclassifiedGenre(genre: string | null | undefined): boolean {
  return UNCLASSIFIED_GENRE_NAMES.has((genre ?? '').trim().toLowerCase());
}

const LEGACY_ROBLOX_GENRE_MAP: Record<string, string> = {
  'town and city': 'Roleplay & Avatar Sim',
  'roleplay': 'Roleplay & Avatar Sim',
  'roleplay & avatar sim': 'Roleplay & Avatar Sim',
  'social': 'Roleplay & Avatar Sim',
  'simulation': 'Simulation',
  'rpg': 'RPG',
  'medieval': 'RPG',
  'fantasy': 'RPG',
  'fighting': 'Action',
  'action': 'Action',
  'ninja': 'Action',
  'military': 'Shooter',
  'fps': 'Shooter',
  'shooter': 'Shooter',
  'horror': 'Horror',
  'scary': 'Horror',
  'survival': 'Survival',
  'obby & platformer': 'Obby & Platformer',
  'obby': 'Obby & Platformer',
  'sports': 'Sports & Racing',
  'sports & racing': 'Sports & Racing',
  'racing': 'Sports & Racing',
  'skate park': 'Sports & Racing',
  'adventure': 'Adventure',
  'sci-fi': 'Adventure',
  'western': 'Adventure',
  'naval': 'Adventure',
  'pirate': 'Adventure',
  'strategy': 'Strategy',
  'tower defense': 'Tower Defense',
  'tycoon': 'Tycoon',
  'puzzle': 'Puzzle & Party',
  'party & casual': 'Puzzle & Party',
  'puzzle & party': 'Puzzle & Party',
  'comedy': 'Puzzle & Party',
  'entertainment': 'Puzzle & Party',
};

const TEXT_GENRE_PATTERNS: Array<{ genre: string; regex: RegExp }> = [
  { genre: 'Tower Defense', regex: /\b(tower\s*defense|\btd\b|defend the base|wave defense)\b/i },
  { genre: 'Obby & Platformer', regex: /\b(obby|parkour|tower of|difficulty chart|obstacle course|escape\s+\w+|jump\s+every|climb\s+a|bridge\s+challenge|glass\s+bridge)\b/i },
  { genre: 'Tycoon', regex: /\b(tycoon|build your own|factory|empire|business|restaurant|bakery|theme park|mine\s+empire)\b/i },
  { genre: 'Horror', regex: /\b(horror|scary|haunted|doors|nightmare|anomaly|backrooms|nights?\s+in|nights?\s+at|mimic|asylum|creepy|killer|slasher|jumpscare)\b/i },
  { genre: 'Roleplay & Avatar Sim', regex: /\b(\brp\b|roleplay|brookhaven|berry avenue|adopt|avatar|outfit|dress\s+to|catalog|hangout|club|high\s*school|daycare|family|life\s+in|city\s+life|salon|fashion)\b/i },
  { genre: 'Shooter', regex: /\b(shooter|\bfps\b|gunfight|sniper|arsenal|rivals|battle\s*royale|warfare|frontlines|airsoft|paintball|zombie\s+shooter|duels?)\b/i },
  { genre: 'Sports & Racing', regex: /\b(racing|drift|driving|car\s+sim|dealership|football|soccer|basketball|volleyball|tennis|boxing|golf|hockey|baseball|f1|kart|bike|motorcycle|truck|flight|airline)\b/i },
  { genre: 'RPG', regex: /\b(\brpg\b|anime|piece|jutsu|slayer|shinobi|ninja|dungeon|quest|boss\s*rush|guild|magic|wizard|awakening|reincarnat|hero|heroes|level\s+up|raid|summon|chronicles|bluelock|saiyan|chakra)\b/i },
  { genre: 'Action', regex: /\b(battlegrounds?|brawl|fight(ing)?|combat|sword|blade|katana|arena|slap\s+battles|ability\s+wars|bedwars|murder|assassin|clash|warrior|melee)\b/i },
  { genre: 'Survival', regex: /\b(surviv(e|al)|disaster|apocalypse|wilderness|raft|island|craft(ing)?|forest|bunker|zombie|evade|hide\s+and\s+seek|infection|outbreak)\b/i },
  { genre: 'Simulation', regex: /\b(simulator|\bsim\b|pet(s)?|hatch|egg(s)?|clicker|RNG|roll|luck|steal\s+a|grow\s+a|fish(ing)?|farm(ing)?|mining|digging|magnet|lifting|training|eat\s+the|collect|merge|idle|incremental|gacha)\b/i },
  { genre: 'Strategy', regex: /\b(strategy|chess|risk|conquest|civilization|commander|rts|tactics|tactical|empire\s+war|nations|territory)\b/i },
  { genre: 'Puzzle & Party', regex: /\b(puzzle|quiz|trivia|draw(ing)?|guess|riddle|party|minigame|board\s+game|uno|monopoly|card\s+game|bingo|word|color\s+block|musical|rhythm|piano|dance|karaoke|spray\s+paint|plate(s)?\s+of\s+fate)\b/i },
  { genre: 'Adventure', regex: /\b(adventure|story|expedition|explore|exploration|mystery|detective|treasure|voyage|odyssey|realm|world\s+of)\b/i },
];

/**
 * Classifies a Roblox experience into a canonical genre using Roblox API genre_l1/genre_l2/genre
 * fields first, then falling back to description and title signals for Roblox's generic "All" tags.
 */
export function classifyExperienceGenre(input: {
  genre?: string | null;
  genreL1?: string | null;
  genreL2?: string | null;
  name?: string | null;
  description?: string | null;
}): string {
  const candidates = [input.genreL1, input.genreL2, input.genre];
  for (const raw of candidates) {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (UNCLASSIFIED_GENRE_NAMES.has(lower)) continue;
    if (LEGACY_ROBLOX_GENRE_MAP[lower]) return LEGACY_ROBLOX_GENRE_MAP[lower];
    return trimmed;
  }

  // Fallback: inspect title + description for concrete genre signals
  const titleText = (input.name ?? '').trim();
  const descText = (input.description ?? '').trim().slice(0, 600);
  if (titleText) {
    for (const { genre, regex } of TEXT_GENRE_PATTERNS) {
      if (regex.test(titleText)) return genre;
    }
  }
  if (descText) {
    for (const { genre, regex } of TEXT_GENRE_PATTERNS) {
      if (regex.test(descText)) return genre;
    }
  }

  return 'Unclassified';
}

/**
 * Aggregates Genre CCU Share across the full index.
 * Lists the top 10 real genres (including Puzzle & Party, Adventure, Obby & Platformer),
 * folds any remaining named genres into "Other", and keeps "Unclassified" as a separate row
 * so counts total games.length and shares total 100.0%.
 */
export function buildGenreCcuShare(games: EnrichedGame[], maxNamedGenres = 10): GenreShareRow[] {
  if (games.length === 0) return [];

  const namedMap = new Map<string, { genre: string; ccu: number; count: number }>();
  let unclassifiedCcu = 0;
  let unclassifiedCount = 0;
  let tailOtherCcu = 0;
  let tailOtherCount = 0;
  let totalCcu = 0;

  for (const g of games) {
    const ccu = typeof g.playing === 'number' && Number.isFinite(g.playing) ? Math.max(0, g.playing) : 0;
    totalCcu += ccu;
    const rawGenre = (g.genre ?? '').trim();
    if (isUnclassifiedGenre(rawGenre)) {
      unclassifiedCcu += ccu;
      unclassifiedCount += 1;
    } else {
      const entry = namedMap.get(rawGenre) ?? { genre: rawGenre, ccu: 0, count: 0 };
      entry.ccu += ccu;
      entry.count += 1;
      namedMap.set(rawGenre, entry);
    }
  }

  const sortedNamed = Array.from(namedMap.values()).sort(
    (a, b) => b.ccu - a.ccu || b.count - a.count || a.genre.localeCompare(b.genre)
  );

  const primary = sortedNamed.slice(0, maxNamedGenres);
  for (const tail of sortedNamed.slice(maxNamedGenres)) {
    tailOtherCcu += tail.ccu;
    tailOtherCount += tail.count;
  }

  const combined: Array<{
    genre: string;
    ccu: number;
    count: number;
    isOther?: boolean;
    isUnclassified?: boolean;
  }> = [...primary];

  if (tailOtherCount > 0) {
    combined.push({
      genre: 'Other',
      ccu: tailOtherCcu,
      count: tailOtherCount,
      isOther: true,
    });
  }

  if (unclassifiedCount > 0) {
    combined.push({
      genre: 'Unclassified',
      ccu: unclassifiedCcu,
      count: unclassifiedCount,
      isOther: true,
      isUnclassified: true,
    });
  }

  const maxCcu = Math.max(1, ...combined.map((r) => r.ccu));

  // Largest-remainder reconciliation in tenths of a percent (1000 tenths = 100.0%)
  const rawTenths = combined.map((r) => (totalCcu > 0 ? (r.ccu / totalCcu) * 1000 : 0));
  const floorTenths = rawTenths.map((v) => Math.floor(v));
  let remainder = totalCcu > 0 ? 1000 - floorTenths.reduce((a, b) => a + b, 0) : 0;

  if (remainder > 0) {
    const order = rawTenths
      .map((v, idx) => ({ idx, frac: v - floorTenths[idx] }))
      .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (let i = 0; i < remainder && i < order.length; i++) {
      floorTenths[order[i].idx] += 1;
    }
  }

  return combined.map((item, idx) => ({
    ...item,
    sharePct: floorTenths[idx] / 10,
    barPct: item.ccu > 0 ? Math.max(4, Math.round((item.ccu / maxCcu) * 100)) : 0,
  }));
}

export function formatAlertRuleInWords(
  alert: Pick<import('../types/mt').AlertRule, 'alertType' | 'threshold'>
): string {
  switch (alert.alertType) {
    case 'ccu_above':
      return `CCU above ${formatExactNumber(alert.threshold)}`;
    case 'ccu_below':
      return `CCU below ${formatExactNumber(alert.threshold)}`;
    case 'ccu_spike':
      return `CCU up ${alert.threshold}% in 1h`;
    case 'ccu_drop':
      return `CCU down ${alert.threshold}% in 1h`;
    case 'growth_above':
      return `7d CCU growth above ${alert.threshold}%`;
    case 'new_peak':
      return 'New peak CCU';
    case 'favorites_milestone':
      return `Favorites above ${formatExactNumber(alert.threshold)}`;
    default:
      return `CCU threshold ${formatExactNumber(alert.threshold)}`;
  }
}

export function getAlertRuleName(
  alert: Pick<import('../types/mt').AlertRule, 'alertType' | 'threshold'>
): string {
  return formatAlertRuleInWords(alert);
}

export function isPlainSyncNotification(message: string): boolean {
  const lower = (message ?? '').toLowerCase();
  return (
    lower.includes('synced live') ||
    lower.includes('synced successfully') ||
    lower.includes('baseline captured')
  );
}

export function formatThresholdAlertText(params: {
  gameName: string;
  threshold: number;
  unit?: string;
  ruleName: string;
  timeLabel?: string;
}): string {
  const unit = params.unit ?? 'CCU';
  const thresholdFormatted =
    unit.startsWith('%') ? `${params.threshold}${unit}` : `${formatExactNumber(params.threshold)} ${unit}`;
  const core = `${params.gameName} crossed ${thresholdFormatted} · rule "${params.ruleName}"`;
  return params.timeLabel ? `${core} · ${params.timeLabel}` : core;
}

export interface FormattedThresholdAlert {
  id: number;
  gameId: number;
  universeId: number | null;
  line: string;
  createdAt: string;
  isRead: boolean;
}

/**
 * Filters out plain sync notifications and formats real threshold crossings as:
 * [game] crossed [threshold] CCU · rule "[rule name]" · [time]
 */
export function getThresholdAlertEntries(
  notifications: import('../types/mt').AlertNotificationRecord[],
  alerts: import('../types/mt').AlertRule[],
  games: EnrichedGame[],
  nowMs: number = Date.now(),
  maxAgeHours = 24
): FormattedThresholdAlert[] {
  const alertById = new Map(alerts.map((a) => [a.id, a]));
  const gameById = new Map(games.map((g) => [g.id, g]));

  const entries: FormattedThresholdAlert[] = [];
  for (const n of notifications) {
    if (isPlainSyncNotification(n.message)) continue;
    const createdMs = new Date(n.createdAt).getTime();
    if (!Number.isFinite(createdMs)) continue;
    if (maxAgeHours > 0 && (nowMs - createdMs) / 3600_000 > maxAgeHours) continue;

    const rule = n.alertId !== null ? alertById.get(n.alertId) : undefined;
    const game = gameById.get(n.gameId);
    const timeLabel = new Date(createdMs).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    let line: string;
    if (rule && game) {
      const unit =
        rule.alertType === 'favorites_milestone'
          ? 'favorites'
          : rule.alertType === 'ccu_spike'
          ? '% CCU'
          : 'CCU';
      line = formatThresholdAlertText({
        gameName: game.name,
        threshold: rule.threshold,
        unit,
        ruleName: getAlertRuleName(rule),
        timeLabel,
      });
    } else if (n.message.includes('· rule "')) {
      line = n.message.includes(`· ${timeLabel}`) ? n.message : `${n.message} · ${timeLabel}`;
    } else {
      // Skip notifications that cannot be verified as a real threshold rule crossing
      continue;
    }

    entries.push({
      id: n.id,
      gameId: n.gameId,
      universeId: game?.universeId ?? null,
      line,
      createdAt: n.createdAt,
      isRead: n.isRead,
    });
  }

  return entries.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/**
 * Returns true ONLY when a module's data timestamp is meaningfully older than the global sync.
 */
export function isModuleDataOlderThanGlobal(
  moduleIso: string | null | undefined,
  globalIso: string | null | undefined,
  toleranceMs = 5 * 60_000
): boolean {
  if (!moduleIso || !globalIso) return false;
  const modMs = new Date(moduleIso).getTime();
  const globMs = new Date(globalIso).getTime();
  if (!Number.isFinite(modMs) || !Number.isFinite(globMs)) return false;
  return globMs - modMs > toleranceMs;
}

export interface IndexProgressInfo {
  indexedCount: number;
  queuedCount: number;
  newlyDiscoveredCount: number;
  targetTotal: number;
  isIndexing: boolean;
  pct: number;
  label: string;
}

/**
 * Single source of truth for the workspace index counter.
 * Uses rolling queue wording ("1,444 indexed · 300 queued") while indexing,
 * "Indexing complete" when empty, and "Indexing complete · +N new" when discovery adds games afterward.
 */
export function deriveIndexProgress(
  indexedCount: number,
  autoIndexStatus: {
    discoveredTotal?: number;
    queueRemaining?: number;
    waveInFlight?: boolean;
  } | null | undefined,
  newlyDiscoveredCount: number = 0
): IndexProgressInfo {
  const safeIndexed = Math.max(0, Math.floor(indexedCount));
  const discovered = Math.max(0, Math.floor(autoIndexStatus?.discoveredTotal ?? 0));
  const explicitRemaining = Math.max(0, Math.floor(autoIndexStatus?.queueRemaining ?? 0));
  const inferredRemaining = Math.max(0, discovered - safeIndexed);
  const queuedCount = Math.max(explicitRemaining, inferredRemaining);
  const safeNew = queuedCount === 0 ? Math.max(0, Math.floor(newlyDiscoveredCount)) : 0;
  const targetTotal = safeIndexed + queuedCount;
  const isIndexing = Boolean(autoIndexStatus && queuedCount > 0);
  const pct =
    targetTotal > 0 ? Math.min(100, Math.max(0, Math.round((safeIndexed / targetTotal) * 100))) : 100;
  const label =
    queuedCount > 0
      ? `${formatExactNumber(safeIndexed)} indexed · ${formatExactNumber(queuedCount)} queued`
      : safeNew > 0
      ? `Indexing complete · +${formatExactNumber(safeNew)} new`
      : 'Indexing complete';

  return {
    indexedCount: safeIndexed,
    queuedCount,
    newlyDiscoveredCount: safeNew,
    targetTotal,
    isIndexing,
    pct,
    label,
  };
}

/**
 * Merges incoming catalog updates monotonically so total indexed experiences
 * never decrease between page loads unless an explicit reset event occurred.
 */
export function mergeMonotonicGames(
  previousGames: EnrichedGame[],
  incomingGames: EnrichedGame[],
  explicitReset = false
): EnrichedGame[] {
  if (explicitReset) {
    return rankActiveLeaders(incomingGames, incomingGames.length);
  }
  const byUniverse = new Map<number, EnrichedGame>();
  for (const prev of previousGames) {
    byUniverse.set(prev.universeId, prev);
  }
  for (const next of incomingGames) {
    const existing = byUniverse.get(next.universeId);
    if (!existing) {
      byUniverse.set(next.universeId, next);
      continue;
    }
    const existingSnaps = existing.snapshots ?? [];
    const nextSnaps = next.snapshots ?? [];
    // Merge unique snapshot timestamps so historical readings are never lost on reload
    const snapByTime = new Map<string, GameSnapshot>();
    for (const s of existingSnaps) snapByTime.set(s.collectedAt, s);
    for (const s of nextSnaps) snapByTime.set(s.collectedAt, s);
    const mergedSnaps = Array.from(snapByTime.values()).sort(
      (a, b) => new Date(a.collectedAt).getTime() - new Date(b.collectedAt).getTime()
    );
    byUniverse.set(
      next.universeId,
      enrichGame(
        {
          ...existing,
          ...next,
          id: existing.id,
          iconUrl: next.iconUrl ?? existing.iconUrl,
          thumbnailUrl: next.thumbnailUrl ?? existing.thumbnailUrl,
          firstDiscoveredAt: existing.firstDiscoveredAt || next.firstDiscoveredAt,
        },
        mergedSnaps
      )
    );
  }
  return rankActiveLeaders(Array.from(byUniverse.values()), byUniverse.size);
}

export function getAlertMetricValue(
  alertType: import('../types/mt').AlertType,
  game: Pick<EnrichedGame, 'playing' | 'favorites' | 'metrics'> | null | undefined
): number | null {
  if (!game) return null;
  switch (alertType) {
    case 'ccu_above':
    case 'ccu_below':
    case 'new_peak':
      return game.playing;
    case 'favorites_milestone':
      return game.favorites;
    case 'ccu_spike':
    case 'ccu_drop':
    case 'growth_above':
      return game.metrics.ccuGrowthPct24h;
    default:
      return game.playing;
  }
}

export function isAlertConditionMet(
  alertType: import('../types/mt').AlertType,
  threshold: number,
  metricValue: number | null
): boolean {
  if (metricValue === null || !Number.isFinite(metricValue)) return false;
  switch (alertType) {
    case 'ccu_above':
    case 'favorites_milestone':
    case 'ccu_spike':
    case 'growth_above':
      return metricValue >= threshold;
    case 'new_peak':
      return metricValue > threshold;
    case 'ccu_below':
      return metricValue <= threshold;
    case 'ccu_drop':
      return metricValue <= -Math.abs(threshold);
    default:
      return false;
  }
}

export interface AlertCrossingEvaluation {
  crossed: boolean;
  nextConditionMet: boolean;
  evaluatedValue: number | null;
}

/**
 * Stateful crossing detector: only fires when transitioning from false -> true.
 * Rules created while already above/below threshold start with prevConditionMet = true
 * and will not fire until the metric drops back across and crosses again.
 */
export function evaluateAlertCrossing(params: {
  alertType: import('../types/mt').AlertType;
  threshold: number;
  prevConditionMet: boolean | null | undefined;
  nextMetricValue: number | null;
}): AlertCrossingEvaluation {
  const nextConditionMet = isAlertConditionMet(
    params.alertType,
    params.threshold,
    params.nextMetricValue
  );
  const crossed = params.prevConditionMet === false && nextConditionMet === true;
  return {
    crossed,
    nextConditionMet,
    evaluatedValue: params.nextMetricValue,
  };
}

export interface AlertRuleStatusDisplay {
  kind: 'active' | 'paused' | 'already_met';
  label: string;
}

export function getAlertRuleStatusDisplay(
  rule: Pick<
    import('../types/mt').AlertRule,
    'alertType' | 'threshold' | 'enabled' | 'lastTriggeredAt' | 'lastConditionMet' | 'lastEvaluatedValue'
  >,
  game?: Pick<EnrichedGame, 'playing' | 'favorites' | 'metrics'> | null
): AlertRuleStatusDisplay {
  if (!rule.enabled) {
    return { kind: 'paused', label: 'Paused' };
  }

  const currentVal = getAlertMetricValue(rule.alertType, game) ?? rule.lastEvaluatedValue ?? null;
  const currentlyMet =
    rule.lastConditionMet === true ||
    (rule.lastConditionMet == null && isAlertConditionMet(rule.alertType, rule.threshold, currentVal));

  if (currentlyMet && !rule.lastTriggeredAt) {
    const isPct =
      rule.alertType === 'ccu_spike' ||
      rule.alertType === 'ccu_drop' ||
      rule.alertType === 'growth_above';
    const valStr =
      currentVal !== null
        ? isPct
          ? `${currentVal >= 0 ? '+' : ''}${currentVal.toFixed(1)}%`
          : formatCompactNumber(currentVal)
        : 'current';
    const dir = rule.alertType === 'ccu_below' || rule.alertType === 'ccu_drop' ? 'below' : 'above';
    return {
      kind: 'already_met',
      label: `Already ${dir} (${valStr})`,
    };
  }

  return { kind: 'active', label: 'Active' };
}

/**
 * Returns true if a note record is a system-generated baseline/telemetry event
 * rather than a user-written research note.
 */
export function isSystemEventNote(note: { content: string; category?: string | null }): boolean {
  const lower = (note.content ?? '').toLowerCase();
  const cat = (note.category ?? '').toLowerCase();
  return (
    cat === 'system event' ||
    lower.includes('baseline captured') ||
    lower.includes('collect live snapshots to track ccu trajectory')
  );
}

export interface PreparedSparkline {
  points: Array<{ ccu: number; collectedAt: string; ms: number }>;
  canRender: boolean;
  spanMs: number;
  windowLabel: string;
  pctChange: number | null;
  pctChangeLabel: string;
  isFlat: boolean;
  isNeutralColor: boolean;
  tooltip: string;
}

/**
 * Prepares snapshot data for sparklines:
 * - Excludes suspect, partial, and unavailable snapshots
 * - Dedupes identical consecutive snapshots (same CCU value back-to-back)
 * - Requires 3+ distinct trusted snapshots before rendering
 * - Computes % change across the plotted window and flags flat (< 1% move)
 * - Labels the observed span ("last 40m", "last 2h", etc.) on hover
 * - Uses neutral gray until the span is at least 1 hour or when change is < 1%
 */
export function prepareSparklineSeries(snapshots: GameSnapshot[] = []): PreparedSparkline {
  const sorted = snapshots
    .filter((s) => isTrustedSnapshot(s))
    .map((s) => ({
      ccu: s.ccu as number,
      collectedAt: s.collectedAt,
      ms: new Date(s.collectedAt).getTime(),
    }))
    .filter((p) => Number.isFinite(p.ms))
    .sort((a, b) => a.ms - b.ms);

  const deduped: Array<{ ccu: number; collectedAt: string; ms: number }> = [];
  for (const pt of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.ccu === pt.ccu) {
      // Collapse identical consecutive readings so repeated polls don't fabricate trend points
      continue;
    }
    deduped.push(pt);
  }

  const recent = deduped.slice(-16);
  if (recent.length < 3) {
    const count = recent.length;
    return {
      points: recent,
      canRender: false,
      spanMs: 0,
      windowLabel: '',
      pctChange: null,
      pctChangeLabel: '—',
      isFlat: true,
      isNeutralColor: true,
      tooltip:
        count === 0
          ? 'No trusted CCU snapshots recorded yet. Requires 3+ distinct snapshots.'
          : `${pluralize(count, 'distinct trusted snapshot')} recorded. Requires 3+ distinct snapshots to plot trend.`,
    };
  }

  const first = recent[0];
  const last = recent[recent.length - 1];
  const spanMs = Math.max(0, last.ms - first.ms);
  const windowLabel = `last ${formatDurationCompact(spanMs)}`;
  const pctChange = first.ccu > 0 ? ((last.ccu - first.ccu) / first.ccu) * 100 : 0;
  const isFlat = Math.abs(pctChange) < 1;
  const pctChangeLabel = formatPercent(pctChange, true);
  const isNeutralColor = spanMs < 3_600_000 || isFlat;
  const tooltip = `${windowLabel} (${recent.length} snapshots): ${formatExactNumber(first.ccu)} → ${formatExactNumber(last.ccu)} CCU (${pctChangeLabel})${
    isFlat ? ' · Flat (<1% move)' : spanMs < 3_600_000 ? ' · Neutral color until 1h+ span' : ''
  }`;

  return {
    points: recent,
    canRender: true,
    spanMs,
    windowLabel,
    pctChange,
    pctChangeLabel,
    isFlat,
    isNeutralColor,
    tooltip,
  };
}

export const STARTER_TEMPLATE_NAMES = new Set<string>([
  'High CCU, Low Visits',
  'Games With 85%+ Like Ratio',
  'Fast Growing Simulators',
  'High Peak CCU, Low Current CCU',
]);

/**
 * Ensures the four canned starter queries always carry isTemplate: true (even when loaded
 * from legacy localStorage or SQL records) so "Your saved queries" starts cleanly empty.
 */
export function normalizeSavedFilters(
  filters: import('../types/mt').SavedFilterConfig[],
  starterTemplates: import('../types/mt').SavedFilterConfig[] = []
): import('../types/mt').SavedFilterConfig[] {
  const seenNames = new Set<string>();
  const normalized = filters.map((f) => {
    seenNames.add(f.name);
    if (f.isTemplate || STARTER_TEMPLATE_NAMES.has(f.name)) {
      return { ...f, isTemplate: true };
    }
    return { ...f, isTemplate: false };
  });

  // Guarantee all starter templates exist in the Starter Templates section
  for (const tpl of starterTemplates) {
    if (!seenNames.has(tpl.name)) {
      normalized.push({ ...tpl, isTemplate: true });
      seenNames.add(tpl.name);
    }
  }

  return normalized;
}




