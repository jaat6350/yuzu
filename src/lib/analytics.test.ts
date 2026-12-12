import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCatalogTokenFrequency,
  buildCcuRankMap,
  buildCsv,
  buildGenreCcuShare,
  buildHonestCcuTimeline,
  calculateLikeRatio,
  calculateMetricsForGame,
  calculateSameGamesCcuDelta,
  classifyExperienceGenre,
  deriveIndexProgress,
  enrichGame,
  evaluateAlertCrossing,
  evaluateFilterGroup,
  evaluatePollBatchQuality,
  formatAlertRuleInWords,
  formatCompactNumber,
  formatExactNumber,
  formatPercent,
  formatRelativeUpdated,
  formatTrendingWindowShort,
  formatUnlockTime,
  formatVisitsPerCcu,
  getAlertRuleStatusDisplay,
  getThresholdAlertEntries,
  isModuleDataOlderThanGlobal,
  isSystemEventNote,
  isTrustedSnapshot,
  isUnclassifiedGenre,
  mergeMonotonicGames,
  normalizeSavedFilters,
  pluralize,
  prepareSparklineSeries,
  rankActiveLeaders,
  rankTrendingGames,
  reconcileIndexMetrics,
  resolveTrendingWindow,
  scoreConceptOriginality,
  scoreHiddenGem,
  sortEnrichedGames,
} from './analytics';
import { hashPassword, isPasswordHashed, verifyPassword } from '../db/scouts';
import { fetchArtworkForUniverseIds } from './roblox-api';
import { REAL_ROBLOX_CATALOG } from './real-catalog';
import type { AlertNotificationRecord, AlertRule, FilterGroup, GameRecord, GameSnapshot } from '../types/mt';

const NOW = new Date('2026-12-01T10:00:00.000Z').getTime();

function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: 1,
    universeId: 10001,
    rootPlaceId: 20001,
    name: 'Abyssal Relic Hunters',
    description: 'Deep sea exploration simulator',
    creatorId: 500,
    creatorName: 'Tideworks',
    creatorType: 'Group',
    creatorGroupName: 'Tideworks Studio',
    genre: 'Adventure',
    playing: 3200,
    visits: 4_500_000,
    favorites: 180_000,
    likes: 45_000,
    dislikes: 4_000,
    maxPlayers: 20,
    iconUrl: null,
    thumbnailUrl: null,
    robloxUrl: 'https://www.roblox.com/games/20001',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z',
    firstDiscoveredAt: '2026-11-26T00:00:00.000Z',
    lastSyncedAt: new Date(NOW - 5 * 60_000).toISOString(),
    lastMetadataSyncedAt: new Date(NOW - 60 * 60_000).toISOString(),
    trackingStatus: 'active',
    dataSource: 'seed_baseline',
    ...overrides,
  };
}

function makeSnapshots(ccuPoints: Array<{ hoursAgo: number; ccu: number | null; visits?: number }>): GameSnapshot[] {
  return ccuPoints.map((p, idx) => ({
    id: idx + 1,
    gameId: 1,
    universeId: 10001,
    ccu: p.ccu,
    visits: p.visits ?? 4_000_000 + idx * 50_000,
    favorites: 160_000 + idx * 2000,
    likes: 44_000 + idx * 100,
    dislikes: 4_000,
    collectedAt: new Date(NOW - p.hoursAgo * 3600_000).toISOString(),
    collectionStatus: p.ccu === null ? 'unavailable' : 'complete',
  }));
}

test('like ratio and missing data remain honest', () => {
  assert.equal(Math.round((calculateLikeRatio(90, 10) ?? 0) * 10) / 10, 90);
  assert.equal(calculateLikeRatio(0, 0), null);
  assert.equal(calculateLikeRatio(null, 10), null);

  const sparseGame = makeGame({ playing: null, likes: null, dislikes: null });
  const metrics = calculateMetricsForGame(sparseGame, [], NOW);
  assert.equal(metrics.likeRatio, null);
  assert.equal(metrics.ccuGrowthPct24h, null);
  assert.equal(metrics.ccuGrowthPct7d, null);
  assert.equal(metrics.peakCcu, null);
});

test('historical CCU growth, peak, and consistency calculations', () => {
  const game = makeGame({ playing: 3200 });
  const snaps = makeSnapshots([
    { hoursAgo: 168, ccu: 1600 }, // 7d ago -> +100%
    { hoursAgo: 120, ccu: 1900 },
    { hoursAgo: 72, ccu: 2100 },
    { hoursAgo: 48, ccu: 2300 },
    { hoursAgo: 24, ccu: 2600 }, // 24h ago -> +23.08%
    { hoursAgo: 6, ccu: 2900 },
    { hoursAgo: 1, ccu: 3100 },
    { hoursAgo: 0, ccu: 3200 },
  ]);
  const m = calculateMetricsForGame(game, snaps, NOW);
  assert.equal(m.peakCcu, 3200);
  assert.equal(m.minCcu, 1600);
  assert.ok(m.ccuGrowthPct7d !== null && Math.abs(m.ccuGrowthPct7d - 100) < 0.5);
  assert.ok(m.ccuGrowthPct24h !== null && Math.abs(m.ccuGrowthPct24h - 23.07) < 0.5);
  assert.equal(m.growthConsistency, 100);
  assert.equal(m.positiveGrowthPeriods, 7);
});

test('nested AND/OR Analyze filter engine and missing-value safety', () => {
  const g1 = enrichGame(
    makeGame({ id: 1, name: 'High CCU Low Visits', playing: 2500, visits: 10_000_000 }),
    makeSnapshots([{ hoursAgo: 24, ccu: 2000 }, { hoursAgo: 0, ccu: 2500 }]),
    NOW
  );
  const g2 = enrichGame(
    makeGame({ id: 2, name: 'Missing Likes Game', playing: 500, visits: 90_000_000, likes: null, dislikes: null }),
    makeSnapshots([{ hoursAgo: 24, ccu: 300 }, { hoursAgo: 0, ccu: 500 }]),
    NOW
  );

  const filter: FilterGroup = {
    id: 'root',
    type: 'group',
    logic: 'OR',
    children: [
      {
        id: 'g1',
        type: 'group',
        logic: 'AND',
        children: [
          { id: 'c1', type: 'condition', field: 'playing', operator: 'gt', value: '2000' },
          { id: 'c2', type: 'condition', field: 'visits', operator: 'lt', value: '50000000' },
        ],
      },
      {
        id: 'c3',
        type: 'condition',
        field: 'likeRatio',
        operator: 'gt',
        value: '85',
      },
    ],
  };

  assert.equal(evaluateFilterGroup(g1, filter), true);
  // Missing likeRatio must NOT be treated as 0 or pass > 85
  assert.equal(evaluateFilterGroup(g2, filter), false);

  const unavailableCheck: FilterGroup = {
    id: 'root2',
    type: 'group',
    logic: 'AND',
    children: [{ id: 'u1', type: 'condition', field: 'likeRatio', operator: 'is_unavailable', value: '' }],
  };
  assert.equal(evaluateFilterGroup(g2, unavailableCheck), true);
});

test('multi-rule sorting puts nulls last', () => {
  const g1 = enrichGame(makeGame({ id: 1, playing: 1000, likes: 90, dislikes: 10 }), [], NOW);
  const g2 = enrichGame(makeGame({ id: 2, playing: 1000, likes: 95, dislikes: 5 }), [], NOW);
  const g3 = enrichGame(makeGame({ id: 3, playing: null }), [], NOW);

  const sorted = sortEnrichedGames([g3, g1, g2], [
    { field: 'playing', direction: 'desc' },
    { field: 'likeRatio', direction: 'desc' },
  ]);
  assert.deepEqual(
    sorted.map((g) => g.id),
    [2, 1, 3]
  );
});

test('Hidden Gems scoring produces numeric-only reasons, 100% formula breakdown, and fixed pluralization', () => {
  const rich = enrichGame(
    makeGame({
      id: 1,
      playing: 3200,
      visits: 4_500_000,
      updatedAt: new Date(NOW - 24 * 3600_000).toISOString(), // 1 day ago
    }),
    makeSnapshots([
      { hoursAgo: 168, ccu: 1400 },
      { hoursAgo: 120, ccu: 1700 },
      { hoursAgo: 96, ccu: 2000 },
      { hoursAgo: 72, ccu: 2200 },
      { hoursAgo: 48, ccu: 2500 },
      { hoursAgo: 24, ccu: 2800 },
      { hoursAgo: 6, ccu: 3000 },
      { hoursAgo: 0, ccu: 3200 },
    ]),
    NOW
  );
  const sparse = enrichGame(
    makeGame({ id: 2, playing: 400, visits: 90_000_000, likes: 500, dislikes: 500, updatedAt: new Date(NOW - 120 * 24 * 3600_000).toISOString() }),
    [],
    NOW
  );

  const rankMap = buildCcuRankMap([rich, sparse]);
  const richScore = scoreHiddenGem(rich, undefined, NOW, undefined, rankMap.get(rich.id) ?? null);
  const sparseScore = scoreHiddenGem(sparse, undefined, NOW, undefined, rankMap.get(sparse.id) ?? null);

  assert.ok(richScore.overallScore > sparseScore.overallScore);
  assert.ok(richScore.reasons.length >= 2);
  assert.ok(richScore.categories.includes('Rising Stars'));
  assert.match(richScore.scoreFormula, /weights sum to 100%/);
  assert.ok(
    richScore.reasons.every((r) => !/Concept originality|Strong community reception/i.test(r)),
    'reasons should be specific numeric bullets without vague prose or keyword originality'
  );
  assert.ok(richScore.reasons.some((r) => r.includes('1 day ago') && !r.includes('1 days')));
  assert.equal(pluralize(1, 'day'), '1 day');
  assert.equal(pluralize(2, 'day'), '2 days');
});

test('Trending engine only includes games with valid observations for the window', () => {
  const with7d = enrichGame(
    makeGame({ id: 1, playing: 3000 }),
    makeSnapshots([
      { hoursAgo: 168, ccu: 1500 },
      { hoursAgo: 0, ccu: 3000 },
    ]),
    NOW
  );
  const only1h = enrichGame(
    makeGame({ id: 2, playing: 3000 }),
    makeSnapshots([
      { hoursAgo: 1, ccu: 2000 },
      { hoursAgo: 0, ccu: 3000 },
    ]),
    NOW
  );
  const ranked7d = rankTrendingGames([with7d, only1h], 'Fastest Growing', '7d', NOW);
  assert.equal(ranked7d.length, 1);
  assert.equal(ranked7d[0].game.id, 1);
});

test('CSV export quotes values safely', () => {
  const csv = buildCsv(['Game', 'CCU'], [['Obby, "Extreme"', 1200]]);
  assert.equal(csv, 'Game,CCU\n"Obby, ""Extreme""",1200');
});

test('Concept originality separates unique premises/twists from saturated clone templates', () => {
  const catalogGames = [
    enrichGame(makeGame({ id: 10, name: 'Steal a Brainrot', description: 'Steal brainrots!' }), [], NOW),
    enrichGame(makeGame({ id: 11, name: 'Steal with Spider Arms', description: 'Steal items from rivals' }), [], NOW),
    enrichGame(makeGame({ id: 12, name: 'Make Cards!', description: 'Design and collect custom trading cards in a player-run studio.' }), [], NOW),
    enrichGame(makeGame({ id: 13, name: 'obby but you get tinier every stage', description: 'Precision platformer where your avatar shrinks after every checkpoint.' }), [], NOW),
    enrichGame(makeGame({ id: 14, name: 'Meltdown Tycoon', description: 'Manage reactor cooling, wiring circuits, and prevent nuclear meltdowns.' }), [], NOW),
    enrichGame(makeGame({ id: 15, name: 'Mega Easy Obby', description: 'Join our group for codes!' }), [], NOW),
    enrichGame(makeGame({ id: 16, name: '99 Nights in the Forest Modded', description: 'Survive 99 nights' }), [], NOW),
    enrichGame(makeGame({ id: 17, name: 'Realistic Ragdoll Traps', description: 'Physics ragdoll sandbox with custom trap contraptions.' }), [], NOW),
    enrichGame(makeGame({ id: 18, name: 'Free Admin Hangout', description: 'Free admin!' }), [], NOW),
    enrichGame(makeGame({ id: 19, name: 'Block Building Sandbox', description: 'Creative voxel building plots with logic circuits.' }), [], NOW),
  ];

  const corpus = buildCatalogTokenFrequency(catalogGames);

  const cards = scoreConceptOriginality(catalogGames[2], corpus);
  const tinyObby = scoreConceptOriginality(catalogGames[3], corpus);
  const meltdown = scoreConceptOriginality(catalogGames[4], corpus);
  const ragdoll = scoreConceptOriginality(catalogGames[7], corpus);

  const stealClone = scoreConceptOriginality(catalogGames[1], corpus);
  const easyObby = scoreConceptOriginality(catalogGames[5], corpus);
  const nightsMod = scoreConceptOriginality(catalogGames[6], corpus);
  const freeAdmin = scoreConceptOriginality(catalogGames[8], corpus);

  assert.equal(cards.isUniqueConcept, true);
  assert.equal(tinyObby.isUniqueConcept, true);
  assert.equal(meltdown.isUniqueConcept, true);
  assert.equal(ragdoll.isUniqueConcept, true);

  assert.equal(stealClone.isUniqueConcept, false);
  assert.equal(easyObby.isUniqueConcept, false);
  assert.equal(nightsMod.isUniqueConcept, false);
  assert.equal(freeAdmin.isUniqueConcept, false);
});

test('Hidden Gems computes exact visitsPerCcu ratio for threshold checks like 100:1000 and 3000:600000', () => {
  const breakout = enrichGame(
    makeGame({
      id: 21,
      name: 'Make Cards!',
      description: 'Design custom cards and trade decks with other players.',
      playing: 3000,
      visits: 450_000,
    }),
    [],
    NOW
  );
  const ultraEarly = enrichGame(
    makeGame({
      id: 22,
      name: 'Reactor Logic Sandbox',
      description: 'Wire cooling loops and prevent reactor meltdowns.',
      playing: 100,
      visits: 900,
    }),
    [],
    NOW
  );
  const saturated = enrichGame(
    makeGame({
      id: 23,
      name: 'Alchemy Factory',
      description: 'Brew potions on automated conveyor belts.',
      playing: 3000,
      visits: 60_000_000,
    }),
    [],
    NOW
  );

  const resBreakout = scoreHiddenGem(breakout, undefined, NOW);
  const resUltra = scoreHiddenGem(ultraEarly, undefined, NOW);
  const resSaturated = scoreHiddenGem(saturated, undefined, NOW);

  assert.equal(resBreakout.visitsPerCcu, 150);
  assert.ok(resBreakout.visitsPerCcu <= 600_000 / 3000);
  assert.equal(resUltra.visitsPerCcu, 9);
  assert.ok(resUltra.visitsPerCcu <= 1000 / 100);
  assert.equal(resSaturated.visitsPerCcu, 20000);
  assert.ok(resSaturated.visitsPerCcu > 600_000 / 3000);
});

test('buildHonestCcuTimeline starts at first real snapshot without fake leading zeros and marks gaps', () => {
  const singleSnapGame = enrichGame(
    makeGame({ id: 31, playing: 4200 }),
    makeSnapshots([{ hoursAgo: 0, ccu: 4200 }]),
    NOW
  );
  const singleTimeline = buildHonestCcuTimeline([singleSnapGame], NOW);
  assert.equal(singleTimeline.hasMultiPointHistory, false);
  assert.equal(singleTimeline.points.length, 1);
  assert.equal(singleTimeline.points[0].totalCcu, 4200);

  // Multi-point with a real 10-hour gap should insert an explicit null gap point and zero leading-zero buckets
  const multiGame = enrichGame(
    makeGame({ id: 32, playing: 5000 }),
    makeSnapshots([
      { hoursAgo: 12, ccu: 3000 },
      { hoursAgo: 11, ccu: 3200 },
      { hoursAgo: 1, ccu: 4800 },
      { hoursAgo: 0, ccu: 5000 },
    ]),
    NOW
  );
  const multiTimeline = buildHonestCcuTimeline([multiGame], NOW);
  assert.equal(multiTimeline.hasMultiPointHistory, true);
  assert.equal(multiTimeline.gapCount, 1);
  assert.equal(multiTimeline.points[0].totalCcu, 3000);
  assert.ok(multiTimeline.points.some((p) => p.isGap && p.totalCcu === null));
});

test('reconcileIndexMetrics produces unified index counts and real 24h unlock time reason', () => {
  const g1 = enrichGame(makeGame({ id: 41, playing: 1200, visits: 240_000 }), makeSnapshots([{ hoursAgo: 0, ccu: 1200 }]), NOW);
  const g2 = enrichGame(makeGame({ id: 42, playing: 800, visits: 160_000 }), makeSnapshots([{ hoursAgo: 0, ccu: 800 }]), NOW);

  const summary = reconcileIndexMetrics([g1, g2], 10, NOW);
  assert.equal(summary.totalIndexed, 2);
  assert.equal(summary.totalCcu, 2000);
  assert.equal(summary.withMultiPointHistory, 0);
  assert.match(summary.missingHistoryReason, /^24h window unlocks tomorrow at /);
  assert.ok(summary.unlock24hLabel?.startsWith('tomorrow at '));

  assert.equal(formatVisitsPerCcu(240_000, 1200), '200:1');
  assert.equal(formatVisitsPerCcu(240_000, 0), null);
  assert.equal(formatRelativeUpdated(new Date(NOW - 5 * 60_000).toISOString(), NOW), '5m ago');
  assert.equal(formatRelativeUpdated(null, NOW), 'Not synced');
});

test('rankActiveLeaders ranks across full index and top row always equals max(CCU)', () => {
  const fullIndex = [
    enrichGame(makeGame({ id: 101, universeId: 101, name: 'Steal An Egg', playing: 663_000 }), [], NOW),
    enrichGame(makeGame({ id: 102, universeId: 102, name: 'Null CCU Game', playing: null }), [], NOW),
    enrichGame(makeGame({ id: 103, universeId: 103, name: 'Blox Fruits', playing: 311_400 }), [], NOW),
    enrichGame(makeGame({ id: 104, universeId: 104, name: 'Small Obby', playing: 420 }), [], NOW),
    enrichGame(
      makeGame({ id: 105, universeId: 105, name: 'Anime Pixel Legends', playing: 1_240_000 }),
      [],
      NOW
    ),
  ];

  const leaders = rankActiveLeaders(fullIndex, 8);
  const maxCcu = Math.max(...fullIndex.map((g) => g.playing ?? -Infinity));

  assert.equal(leaders.length, 5);
  assert.equal(leaders[0].playing, maxCcu);
  assert.equal(leaders[0].name, 'Anime Pixel Legends');
  assert.equal(leaders[1].name, 'Steal An Egg');
  assert.equal(leaders[leaders.length - 1].playing, null);
});

test('buildGenreCcuShare lists top 10 named genres with separate Unclassified row totaling 100.0%', () => {
  const genres = [
    'RPG',
    'Simulation',
    'Roleplay & Avatar Sim',
    'Action',
    'Strategy',
    'Shooter',
    'Adventure',
    'Horror',
    'Sports & Racing',
    'Puzzle & Party',
    'Obby & Platformer',
    'Tycoon',
    'All',
    '',
  ];
  const index = genres.map((genre, idx) =>
    enrichGame(
      makeGame({
        id: 200 + idx,
        universeId: 200 + idx,
        genre,
        playing: (genres.length - idx) * 1000 + 37,
      }),
      [],
      NOW
    )
  );

  const rows = buildGenreCcuShare(index, 10);
  const unclassifiedRow = rows.find((r) => r.isUnclassified);
  const otherRow = rows.find((r) => r.genre === 'Other');
  const namedRows = rows.filter((r) => !r.isOther);
  const totalCount = rows.reduce((acc, r) => acc + r.count, 0);
  const totalShare = rows.reduce((acc, r) => acc + r.sharePct, 0);

  assert.equal(namedRows.length, 10);
  assert.ok(namedRows.some((r) => r.genre === 'Puzzle & Party'));
  assert.ok(namedRows.some((r) => r.genre === 'Adventure'));
  assert.ok(otherRow, 'expected Other tail row for 11th+ named genres');
  assert.equal(otherRow?.count, 2); // Obby & Platformer + Tycoon
  assert.ok(unclassifiedRow, 'expected separate Unclassified row');
  assert.equal(unclassifiedRow?.genre, 'Unclassified');
  assert.equal(unclassifiedRow?.count, 2); // All + empty
  assert.equal(totalCount, index.length);
  assert.equal(Math.round(totalShare * 10) / 10, 100);
});

test('getThresholdAlertEntries excludes plain syncs and formats rules in plain words with units', () => {
  const game = enrichGame(
    makeGame({ id: 301, universeId: 301, name: 'Anime Pixel Legends', playing: 1_240_000 }),
    [],
    NOW
  );
  const rules: AlertRule[] = [
    {
      id: 1,
      gameId: 301,
      alertType: 'ccu_above',
      threshold: 1_114_655,
      enabled: true,
      lastTriggeredAt: new Date(NOW).toISOString(),
      createdAt: new Date(NOW - 3600_000).toISOString(),
    },
  ];
  const notifications: AlertNotificationRecord[] = [
    {
      id: 1,
      alertId: 1,
      gameId: 301,
      message: 'Anime Pixel Legends synced live at 1,240,000 CCU from Roblox API.',
      metricValue: 1_240_000,
      isRead: false,
      createdAt: new Date(NOW - 60_000).toISOString(),
    },
    {
      id: 2,
      alertId: 1,
      gameId: 301,
      message: 'Anime Pixel Legends crossed 1,114,655 CCU · rule "CCU above 1,114,655"',
      metricValue: 1_240_000,
      isRead: false,
      createdAt: new Date(NOW - 30_000).toISOString(),
    },
  ];

  assert.equal(formatAlertRuleInWords({ alertType: 'ccu_above', threshold: 1_114_655 }), 'CCU above 1,114,655');
  assert.equal(formatAlertRuleInWords({ alertType: 'ccu_spike', threshold: 15 }), 'CCU up 15% in 1h');
  assert.equal(formatAlertRuleInWords({ alertType: 'ccu_drop', threshold: 20 }), 'CCU down 20% in 1h');

  const entries = getThresholdAlertEntries(notifications, rules, [game], NOW);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, 2);
  assert.match(
    entries[0].line,
    /^Anime Pixel Legends crossed 1,114,655 CCU · rule "CCU above 1,114,655" · /
  );
});

test('isModuleDataOlderThanGlobal flags only timestamps strictly older than global sync', () => {
  const globalIso = new Date(NOW).toISOString();
  const intraSweepIso = new Date(NOW - 2 * 60_000).toISOString();
  const olderIso = new Date(NOW - 10 * 60_000).toISOString();

  assert.equal(isModuleDataOlderThanGlobal(globalIso, globalIso), false);
  assert.equal(isModuleDataOlderThanGlobal(intraSweepIso, globalIso), false);
  assert.equal(isModuleDataOlderThanGlobal(olderIso, globalIso), true);
});

test('deriveIndexProgress shows queued count while indexing and Indexing complete when queue is empty', () => {
  const active = deriveIndexProgress(1444, {
    discoveredTotal: 1744,
    queueRemaining: 300,
    waveInFlight: true,
  });
  assert.equal(active.isIndexing, true);
  assert.equal(active.queuedCount, 300);
  assert.equal(active.label, '1,444 indexed · 300 queued');

  const done = deriveIndexProgress(1444, {
    discoveredTotal: 1444,
    queueRemaining: 0,
    waveInFlight: false,
  });
  assert.equal(done.isIndexing, false);
  assert.equal(done.queuedCount, 0);
  assert.equal(done.label, 'Indexing complete');
});

test('mergeMonotonicGames never decreases total index count unless explicitReset is true', () => {
  const prev = [
    enrichGame(makeGame({ id: 1, universeId: 1001, name: 'Game A', playing: 5000 }), makeSnapshots([{ hoursAgo: 2, ccu: 5000 }]), NOW),
    enrichGame(makeGame({ id: 2, universeId: 1002, name: 'Game B', playing: 3000 }), makeSnapshots([{ hoursAgo: 2, ccu: 3000 }]), NOW),
    enrichGame(makeGame({ id: 3, universeId: 1003, name: 'Game C', playing: 1000 }), makeSnapshots([{ hoursAgo: 2, ccu: 1000 }]), NOW),
  ];
  const smallerIncoming = [
    enrichGame(makeGame({ id: 1, universeId: 1001, name: 'Game A', playing: 6200 }), makeSnapshots([{ hoursAgo: 0, ccu: 6200 }]), NOW),
  ];

  const merged = mergeMonotonicGames(prev, smallerIncoming, false);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].universeId, 1001);
  assert.equal(merged[0].playing, 6200);
  assert.equal(merged[0].snapshots?.length, 2);

  const reset = mergeMonotonicGames(prev, smallerIncoming, true);
  assert.equal(reset.length, 1);
});

test('stateful alert rules label Already above/below at creation and only fire on real crossings', () => {
  const highGame = enrichGame(
    makeGame({ id: 401, universeId: 401, name: 'Anime Pixel Legends', playing: 1_440_000 }),
    [],
    NOW
  );
  const alreadyAboveRule: AlertRule = {
    id: 10,
    gameId: 401,
    alertType: 'ccu_above',
    threshold: 10_000,
    enabled: true,
    lastTriggeredAt: null,
    lastEvaluatedValue: 1_440_000,
    lastConditionMet: true,
    lastEvaluatedAt: new Date(NOW).toISOString(),
    createdAt: new Date(NOW).toISOString(),
  };

  const status = getAlertRuleStatusDisplay(alreadyAboveRule, highGame);
  assert.equal(status.kind, 'already_met');
  assert.equal(status.label, 'Already above (1.44M)');

  // Staying above threshold does NOT fire
  const stayAbove = evaluateAlertCrossing({
    alertType: 'ccu_above',
    threshold: 10_000,
    prevConditionMet: true,
    nextMetricValue: 1_500_000,
  });
  assert.equal(stayAbove.crossed, false);
  assert.equal(stayAbove.nextConditionMet, true);

  // Dropping below re-arms without firing
  const dropBelow = evaluateAlertCrossing({
    alertType: 'ccu_above',
    threshold: 10_000,
    prevConditionMet: true,
    nextMetricValue: 8_000,
  });
  assert.equal(dropBelow.crossed, false);
  assert.equal(dropBelow.nextConditionMet, false);

  // Crossing back above fires
  const realCross = evaluateAlertCrossing({
    alertType: 'ccu_above',
    threshold: 10_000,
    prevConditionMet: false,
    nextMetricValue: 12_500,
  });
  assert.equal(realCross.crossed, true);
  assert.equal(realCross.nextConditionMet, true);

  // Already below rule
  const lowGame = enrichGame(makeGame({ id: 402, universeId: 402, playing: 5_000 }), [], NOW);
  const belowStatus = getAlertRuleStatusDisplay(
    {
      alertType: 'ccu_below',
      threshold: 10_000,
      enabled: true,
      lastTriggeredAt: null,
      lastConditionMet: true,
      lastEvaluatedValue: 5_000,
    },
    lowGame
  );
  assert.equal(belowStatus.label, 'Already below (5.0K)');
});

test('isSystemEventNote separates system baseline logs from user-written research notes', () => {
  assert.equal(
    isSystemEventNote({
      content: 'Live Roblox API baseline captured. Use Collect Live Snapshots to track CCU trajectory over time.',
      category: 'Retention Signal',
    }),
    true
  );
  assert.equal(
    isSystemEventNote({
      content: 'Strong D1 loop with rebirth multiplier tied to co-op boss timers.',
      category: 'Gameplay Loop',
    }),
    false
  );
});

test('prepareSparklineSeries dedupes consecutive identical readings, requires 3+ points, labels span, and uses neutral gray under 1h', () => {
  // Identical consecutive snapshots collapse to <3 points -> do not render
  const duped = makeSnapshots([
    { hoursAgo: 0.6, ccu: 1000 },
    { hoursAgo: 0.4, ccu: 1000 },
    { hoursAgo: 0.2, ccu: 1050 },
    { hoursAgo: 0, ccu: 1050 },
  ]);
  const resDuped = prepareSparklineSeries(duped);
  assert.equal(resDuped.canRender, false);
  assert.equal(resDuped.points.length, 2);

  // 3 distinct points across 40 minutes -> renders in neutral gray with "last 40m" label
  const shortSpan = makeSnapshots([
    { hoursAgo: 40 / 60, ccu: 1000 },
    { hoursAgo: 20 / 60, ccu: 1120 },
    { hoursAgo: 0, ccu: 1250 },
  ]);
  const resShort = prepareSparklineSeries(shortSpan);
  assert.equal(resShort.canRender, true);
  assert.equal(resShort.windowLabel, 'last 40m');
  assert.equal(resShort.isNeutralColor, true);
  assert.match(resShort.tooltip, /^last 40m/);

  // 3 distinct points across 2 hours -> renders with semantic color allowed
  const longSpan = makeSnapshots([
    { hoursAgo: 2, ccu: 1000 },
    { hoursAgo: 1, ccu: 1200 },
    { hoursAgo: 0, ccu: 1400 },
  ]);
  const resLong = prepareSparklineSeries(longSpan);
  assert.equal(resLong.canRender, true);
  assert.equal(resLong.windowLabel, 'last 2h');
  assert.equal(resLong.isNeutralColor, false);
});

test('Trending supports 10m and 30m windows and auto-falls back to shortest available window with unlock time', () => {
  const g1 = enrichGame(
    makeGame({ id: 501, universeId: 501, name: 'Pulse Arena', playing: 1500 }),
    makeSnapshots([
      { hoursAgo: 12 / 60, ccu: 1000 },
      { hoursAgo: 0, ccu: 1500 },
    ]),
    NOW
  );
  assert.equal(g1.metrics.ccuChange10m, 500);
  assert.equal(g1.metrics.ccuGrowthPct10m, 50);

  // Requesting 24h when only 10m data exists auto-selects 10m and reports unlock countdown
  const resolved = resolveTrendingWindow([g1], 'Trending Now', '24h', NOW);
  assert.equal(resolved.didFallback, true);
  assert.equal(resolved.effectiveWindow, '10m');
  assert.equal(resolved.entries.length, 1);
  assert.ok(resolved.unlockInLabel !== null);
  assert.ok(resolved.unlockAtIso !== null);
});

test('classifyExperienceGenre reduces Unclassified games using Roblox genre fields, title, and description', () => {
  assert.equal(classifyExperienceGenre({ genreL1: 'Simulation', name: 'Random Game' }), 'Simulation');
  assert.equal(classifyExperienceGenre({ genre: 'All', name: 'Escape Tsunami Obby' }), 'Obby & Platformer');
  assert.equal(classifyExperienceGenre({ genre: 'All', name: 'Theme Park Tycoon 2' }), 'Tycoon');
  assert.equal(classifyExperienceGenre({ genre: 'All', name: '99 Nights in the Forest', description: 'Survive scary anomaly horror nights' }), 'Horror');
  assert.equal(classifyExperienceGenre({ genre: 'All', name: 'Brookhaven RP' }), 'Roleplay & Avatar Sim');
  assert.equal(classifyExperienceGenre({ genre: 'All', name: 'XYZ 999', description: '' }), 'Unclassified');
  assert.equal(isUnclassifiedGenre('Unclassified'), true);
  assert.equal(isUnclassifiedGenre('All'), true);
  assert.equal(isUnclassifiedGenre('Tycoon'), false);
});

test('formatters output em dash instead of Unavailable and starter templates stay out of user saved queries', () => {
  assert.equal(formatCompactNumber(null), '—');
  assert.equal(formatExactNumber(undefined), '—');
  assert.equal(formatPercent(null), '—');

  const legacySaved = [
    {
      id: 1,
      name: 'High CCU, Low Visits',
      description: 'Canned preset missing isTemplate flag',
      filterConfiguration: { id: 'g', type: 'group' as const, logic: 'AND' as const, children: [] },
      sortConfiguration: [],
      timePeriod: '7d',
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    },
    {
      id: 2,
      name: 'My Custom Screen',
      description: 'User saved query',
      filterConfiguration: { id: 'g2', type: 'group' as const, logic: 'AND' as const, children: [] },
      sortConfiguration: [],
      timePeriod: '7d',
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    },
  ];
  const normalized = normalizeSavedFilters(legacySaved);
  assert.equal(normalized.find((f) => f.name === 'High CCU, Low Visits')?.isTemplate, true);
  assert.equal(normalized.find((f) => f.name === 'My Custom Screen')?.isTemplate, false);
});

test('password hashing uses salted scrypt hashes and constant-time verification', () => {
  const h1 = hashPassword('ScoutPass!2026');
  const h2 = hashPassword('ScoutPass!2026');
  assert.equal(isPasswordHashed(h1), true);
  assert.notEqual(h1, h2, 'each hash must use a fresh random salt');
  assert.equal(verifyPassword('ScoutPass!2026', h1), true);
  assert.equal(verifyPassword('WrongPass!2026', h1), false);
  assert.equal(verifyPassword('ScoutPass!2026', 'ScoutPass!2026'), false, 'plaintext must never pass verifyPassword');
});

test('evaluatePollBatchQuality flags partial polls and >20% top-50 swing batches, and metrics exclude suspect snapshots', () => {
  const prevBatch = Array.from({ length: 50 }, (_, i) => ({
    universeId: 1000 + i,
    playing: (50 - i) * 1000,
  }));

  const cleanBatch = prevBatch.map((g) => ({
    universeId: g.universeId,
    playing: Math.round(g.playing * 1.02),
  }));
  const cleanEval = evaluatePollBatchQuality(prevBatch, cleanBatch);
  assert.equal(cleanEval.isSuspect, false);

  const partialBatch = cleanBatch.slice(0, 42);
  const partialEval = evaluatePollBatchQuality(prevBatch, partialBatch);
  assert.equal(partialEval.isSuspect, true);
  assert.match(partialEval.reason ?? '', /Partial poll/i);

  const volatileBatch = prevBatch.map((g, idx) => ({
    universeId: g.universeId,
    playing: idx < 15 ? Math.round(g.playing * 1.45) : Math.round(g.playing * 1.01),
  }));
  const volatileEval = evaluatePollBatchQuality(prevBatch, volatileBatch);
  assert.equal(volatileEval.isSuspect, true);
  assert.equal(volatileEval.movedCount, 15);

  const snaps: GameSnapshot[] = [
    ...makeSnapshots([
      { hoursAgo: 3, ccu: 1000 },
      { hoursAgo: 2, ccu: 1100 },
      { hoursAgo: 1, ccu: 1200 },
    ]),
    {
      id: 99,
      gameId: 1,
      universeId: 10001,
      ccu: 95_000,
      visits: 4_500_000,
      favorites: 180_000,
      likes: 45_000,
      dislikes: 4_000,
      collectedAt: new Date(NOW).toISOString(),
      collectionStatus: 'suspect',
      suspectReason: 'Partial poll',
    },
  ];
  assert.equal(isTrustedSnapshot(snaps[3]), false);
  const metrics = calculateMetricsForGame(makeGame({ playing: 95_000 }), snaps, NOW);
  assert.equal(metrics.peakCcu, 1200, 'suspect spike must not pollute peakCcu');
  assert.equal(metrics.snapshotCount, 3);
  const spark = prepareSparklineSeries(snaps);
  assert.equal(spark.points.length, 3);
  assert.equal(spark.points[spark.points.length - 1].ccu, 1200);
});

test('Trending enforces minCcu default 1,000, requires 3+ snapshots for consistency, blends absolute gain, and reports interval sample', () => {
  assert.equal(formatTrendingWindowShort('10m'), '10 min');
  assert.equal(formatTrendingWindowShort('30m'), '30 min');

  const belowCapGame = enrichGame(
    makeGame({ id: 601, universeId: 601, name: 'Small Obby', playing: 450 }),
    makeSnapshots([
      { hoursAgo: 10 / 60, ccu: 300 },
      { hoursAgo: 0, ccu: 450 },
    ]),
    NOW
  );
  const validGame = enrichGame(
    makeGame({ id: 602, universeId: 602, name: 'Solid Arena', playing: 1450 }),
    makeSnapshots([
      { hoursAgo: 10 / 60, ccu: 1000 },
      { hoursAgo: 0, ccu: 1450 },
    ]),
    NOW
  );

  assert.equal(validGame.metrics.growthConsistency, null, '2 snapshots must not compute consistency');
  const rankedDefault = rankTrendingGames([belowCapGame, validGame], 'Trending Now', '10m', NOW);
  assert.equal(rankedDefault.length, 1);
  assert.equal(rankedDefault[0].game.id, 602);

  const rankedLowCap = rankTrendingGames([belowCapGame, validGame], 'Trending Now', '10m', NOW, 200);
  assert.equal(rankedLowCap.length, 2);

  // Blended absolute CCU gain allows a large game (+30,000 CCU, +20%) to outrank a smaller game (+250 CCU, +25%)
  const smallPctMover = enrichGame(
    makeGame({ id: 603, universeId: 603, name: 'Small Mover', playing: 1250 }),
    makeSnapshots([
      { hoursAgo: 30 / 60, ccu: 1000 },
      { hoursAgo: 20 / 60, ccu: 1050 },
      { hoursAgo: 10 / 60, ccu: 1120 },
      { hoursAgo: 0, ccu: 1250 },
    ]),
    NOW
  );
  const largeRealMover = enrichGame(
    makeGame({ id: 604, universeId: 604, name: 'Mega Breakout', playing: 180_000 }),
    makeSnapshots([
      { hoursAgo: 30 / 60, ccu: 150_000 },
      { hoursAgo: 20 / 60, ccu: 160_000 },
      { hoursAgo: 10 / 60, ccu: 170_000 },
      { hoursAgo: 0, ccu: 180_000 },
    ]),
    NOW
  );
  const blended = rankTrendingGames([smallPctMover, largeRealMover], 'Trending Now', '30m', NOW, 1000);
  assert.equal(blended[0].game.id, 604);
  assert.equal(largeRealMover.metrics.consistencyIntervals, 3);
  assert.equal(largeRealMover.metrics.positiveGrowthPeriods, 3);
});

test('Hidden Gems drops consistency with < 3 snapshots, flags limited data, and spreads top-20 scores cleanly', () => {
  const twoSnapGame = enrichGame(
    makeGame({ id: 701, universeId: 701, playing: 1200, visits: 600_000 }),
    makeSnapshots([
      { hoursAgo: 1, ccu: 1000 },
      { hoursAgo: 0, ccu: 1200 },
    ]),
    NOW
  );
  const twoSnapRes = scoreHiddenGem(twoSnapGame, undefined, NOW);
  assert.equal(twoSnapRes.isLimitedData, true);
  assert.ok(!twoSnapRes.scoreFormula.includes('% Consistency'));

  const cohort = Array.from({ length: 20 }, (_, i) => {
    const ccu = 400 + i * 220;
    const visits = ccu * (25 + i * 280);
    const likePct = 0.72 + (19 - i) * 0.013;
    const likes = Math.round(50_000 * likePct);
    const dislikes = 50_000 - likes;
    return enrichGame(
      makeGame({
        id: 800 + i,
        universeId: 800 + i,
        playing: ccu,
        visits,
        likes,
        dislikes,
        updatedAt: new Date(NOW - (i * 2 + 0.5) * 24 * 3600_000).toISOString(),
      }),
      makeSnapshots([{ hoursAgo: 0, ccu }]),
      NOW
    );
  });

  const scores = cohort.map((g) => scoreHiddenGem(g, undefined, NOW).overallScore).sort((a, b) => b - a);
  const spread = scores[0] - scores[scores.length - 1];
  assert.ok(spread >= 20, `expected wide score spread across top 20, got ${spread.toFixed(1)}`);
  const uniqueScores = new Set(scores);
  assert.ok(uniqueScores.size >= 15, `expected distinct scores, got ${uniqueScores.size} unique out of 20`);
});

test('Unified formatter handles trillions (1.01T), exact commas (1,629), unlock day label, and +N new index badge', () => {
  assert.equal(formatCompactNumber(1_007_210_000_000), '1.01T');
  assert.equal(formatCompactNumber(999_500_000_000), '1.00T');
  assert.equal(formatCompactNumber(1_629), '1.6K');
  assert.equal(formatExactNumber(1629), '1,629');

  const tomorrowIso = new Date(NOW + 24 * 3600_000).toISOString();
  const unlockLabel = formatUnlockTime(tomorrowIso, NOW);
  assert.ok(unlockLabel?.startsWith('tomorrow at '), `expected tomorrow label, got ${unlockLabel}`);

  const withNew = deriveIndexProgress(
    1643,
    { discoveredTotal: 1643, queueRemaining: 0, waveInFlight: false },
    14
  );
  assert.equal(withNew.label, 'Indexing complete · +14 new');
  assert.equal(withNew.newlyDiscoveredCount, 14);
});

test('Same-games hero delta and fixed-cohort trajectory exclude newly added games and mark additions', () => {
  // Game A was present at T-1h and T-0h (10,000 -> 11,000 = +10%)
  const cohortGame = enrichGame(
    makeGame({ id: 901, universeId: 901, name: 'Cohort Alpha', playing: 11_000 }),
    makeSnapshots([
      { hoursAgo: 1, ccu: 10_000 },
      { hoursAgo: 0.5, ccu: 10_500 },
      { hoursAgo: 0, ccu: 11_000 },
    ]),
    NOW
  );
  // Game B was newly added at T-0h with 500,000 CCU — must NOT inflate same-games delta or cohort line
  const newlyAddedGame = enrichGame(
    makeGame({ id: 902, universeId: 902, name: 'Newly Indexed Giant', playing: 500_000 }),
    makeSnapshots([{ hoursAgo: 0, ccu: 500_000 }]),
    NOW
  );

  const delta = calculateSameGamesCcuDelta([cohortGame, newlyAddedGame], NOW);
  assert.ok(delta !== null);
  assert.equal(delta?.cohortCount, 1);
  assert.equal(delta?.windowLabel, '1h');
  assert.equal(Math.round(delta?.pct ?? 0), 10);
  assert.equal(delta?.baselineCcu, 10_000);
  assert.equal(delta?.currentCcu, 11_000);

  const timeline = buildHonestCcuTimeline([cohortGame, newlyAddedGame], NOW);
  assert.equal(timeline.cohortSize, 1);
  assert.equal(timeline.totalAddedGames, 1);
  const latestPoint = timeline.points[timeline.points.length - 1];
  assert.equal(latestPoint.totalCcu, 11_000, 'fixed cohort line must exclude newly added 500k game');
  assert.equal(latestPoint.addedGamesCount, 1);
});

test('prepareSparklineSeries marks <1% moves flat and exposes formatted pctChangeLabel', () => {
  const flatSnaps = makeSnapshots([
    { hoursAgo: 2, ccu: 10_000 },
    { hoursAgo: 1, ccu: 10_040 },
    { hoursAgo: 0, ccu: 10_050 }, // +0.5% -> flat
  ]);
  const flatRes = prepareSparklineSeries(flatSnaps);
  assert.equal(flatRes.canRender, true);
  assert.equal(flatRes.isFlat, true);
  assert.equal(flatRes.pctChangeLabel, '+0.5%');
  assert.match(flatRes.tooltip, /last 2h.*\+0\.5%/);

  const movingSnaps = makeSnapshots([
    { hoursAgo: 2, ccu: 10_000 },
    { hoursAgo: 1, ccu: 10_400 },
    { hoursAgo: 0, ccu: 10_800 }, // +8.0% -> not flat
  ]);
  const moveRes = prepareSparklineSeries(movingSnaps);
  assert.equal(moveRes.canRender, true);
  assert.equal(moveRes.isFlat, false);
  assert.equal(moveRes.pctChangeLabel, '+8.0%');
});

test('mergeMonotonicGames preserves existing non-null iconUrl and thumbnailUrl when incoming update has null artwork', () => {
  const prev = [
    enrichGame(
      makeGame({
        id: 701,
        universeId: 7018190066,
        name: 'Dead Rails',
        playing: 28000,
        iconUrl: 'https://tr.rbxcdn.com/180DAY-692c33a69a3a4b6a4a372ea763731a66/256/256/Image/Png/noFilter',
        thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-ffa0a3617465f28976b9b18485e0ac50/768/432/Image/Png/noFilter',
      }),
      makeSnapshots([{ hoursAgo: 1, ccu: 28000 }]),
      NOW
    ),
  ];
  const throttledUpdate = [
    enrichGame(
      makeGame({
        id: 701,
        universeId: 7018190066,
        name: 'Dead Rails',
        playing: 29100,
        iconUrl: null,
        thumbnailUrl: null,
      }),
      makeSnapshots([{ hoursAgo: 0, ccu: 29100 }]),
      NOW
    ),
  ];

  const merged = mergeMonotonicGames(prev, throttledUpdate, false);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].playing, 29100);
  assert.equal(
    merged[0].iconUrl,
    'https://tr.rbxcdn.com/180DAY-692c33a69a3a4b6a4a372ea763731a66/256/256/Image/Png/noFilter'
  );
  assert.equal(
    merged[0].thumbnailUrl,
    'https://tr.rbxcdn.com/180DAY-ffa0a3617465f28976b9b18485e0ac50/768/432/Image/Png/noFilter'
  );
});

test('fetchArtworkForUniverseIds falls back to /v1/games/icons on Pending/omitted items and supports forceRefresh', async () => {
  const originalFetch = globalThis.fetch;
  let iconUrlVersion = 1;
  const seenUrls: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    seenUrls.push(url);

    if (url.includes('/v1/batch')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              targetId: 9100001,
              state: 'Completed',
              imageUrl: `https://tr.rbxcdn.com/mock-batch-${iconUrlVersion}/256/256/Image/Png/noFilter`,
            },
            {
              targetId: 9100002,
              state: 'Pending',
              imageUrl: null,
            },
            // 9100003 intentionally omitted by batch
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('/v1/games/icons')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              targetId: 9100002,
              state: 'Completed',
              imageUrl: `https://tr.rbxcdn.com/mock-fallback-2-v${iconUrlVersion}/256/256/Image/Png/noFilter`,
            },
            {
              targetId: 9100003,
              state: 'Completed',
              imageUrl: `https://tr.rbxcdn.com/mock-fallback-3-v${iconUrlVersion}/256/256/Image/Png/noFilter`,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (url.includes('/v1/games/multiget/thumbnails')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              universeId: 9100001,
              thumbnails: [
                {
                  state: 'Completed',
                  imageUrl: `https://tr.rbxcdn.com/mock-thumb-1-v${iconUrlVersion}/768/432/Image/Png/noFilter`,
                },
              ],
            },
            {
              universeId: 9100002,
              thumbnails: [
                {
                  state: 'Completed',
                  imageUrl: `https://tr.rbxcdn.com/mock-thumb-2-v${iconUrlVersion}/768/432/Image/Png/noFilter`,
                },
              ],
            },
            {
              universeId: 9100003,
              thumbnails: [
                {
                  state: 'Completed',
                  imageUrl: `https://tr.rbxcdn.com/mock-thumb-3-v${iconUrlVersion}/768/432/Image/Png/noFilter`,
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const first = await fetchArtworkForUniverseIds([9100001, 9100002, 9100003]);
    assert.equal(first.artwork.get(9100001)?.iconUrl, 'https://tr.rbxcdn.com/mock-batch-1/256/256/Image/Png/noFilter');
    assert.equal(first.artwork.get(9100002)?.iconUrl, 'https://tr.rbxcdn.com/mock-fallback-2-v1/256/256/Image/Png/noFilter');
    assert.equal(first.artwork.get(9100003)?.iconUrl, 'https://tr.rbxcdn.com/mock-fallback-3-v1/256/256/Image/Png/noFilter');

    const fallbackCalls = seenUrls.filter((u) => u.includes('/v1/games/icons'));
    assert.equal(fallbackCalls.length, 1);
    assert.ok(fallbackCalls[0].includes('9100002') && fallbackCalls[0].includes('9100003'));

    // Cached call without forceRefresh should still serve v1
    iconUrlVersion = 2;
    const cached = await fetchArtworkForUniverseIds([9100002]);
    assert.equal(cached.artwork.get(9100002)?.iconUrl, 'https://tr.rbxcdn.com/mock-fallback-2-v1/256/256/Image/Png/noFilter');

    // forceRefresh bypasses cache and pulls v2
    const forced = await fetchArtworkForUniverseIds([9100002], { forceRefresh: true });
    assert.equal(forced.artwork.get(9100002)?.iconUrl, 'https://tr.rbxcdn.com/mock-fallback-2-v2/256/256/Image/Png/noFilter');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('REAL_ROBLOX_CATALOG entries carry valid https rbxcdn artwork URLs including Dead Rails and VEF', () => {
  assert.ok(REAL_ROBLOX_CATALOG.length >= 200);
  for (const g of REAL_ROBLOX_CATALOG) {
    assert.ok(
      typeof g.iconUrl === 'string' && g.iconUrl.startsWith('https://tr.rbxcdn.com/'),
      `Missing valid iconUrl for ${g.name} (${g.universeId})`
    );
    if (g.thumbnailUrl !== null) {
      assert.ok(
        typeof g.thumbnailUrl === 'string' && g.thumbnailUrl.startsWith('https://tr.rbxcdn.com/'),
        `Invalid thumbnailUrl for ${g.name} (${g.universeId})`
      );
    }
  }
  const deadRails = REAL_ROBLOX_CATALOG.find((g) => g.universeId === 7018190066);
  assert.ok(deadRails?.iconUrl?.includes('rbxcdn.com'));
  assert.ok(deadRails?.thumbnailUrl?.includes('rbxcdn.com'));

  const vef = REAL_ROBLOX_CATALOG.find((g) => g.universeId === 9865604662);
  assert.ok(vef?.iconUrl?.includes('rbxcdn.com'));
  assert.ok(vef?.thumbnailUrl?.includes('rbxcdn.com'));
});

