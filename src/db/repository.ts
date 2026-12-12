import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  alertNotifications,
  alerts,
  collectionGames,
  collections,
  creators,
  games,
  gameSnapshots,
  recentlyViewed,
  researchNotes,
  savedComparisons,
  savedFilters,
  userSettings,
  watchlists,
} from './schema.ts';
import { buildSeedBundle, DEFAULT_USER_PREFERENCES } from '../lib/seed-data.ts';
import { fetchRobloxExploreCatalog, type RobloxFetchedGame } from '../lib/roblox-api.ts';
import {
  enrichGame,
  evaluateAlertCrossing,
  evaluatePollBatchQuality,
  formatThresholdAlertText,
  getAlertRuleName,
  isAlertConditionMet,
} from '../lib/analytics.ts';
import type {
  AlertNotificationRecord,
  AlertRule,
  AlertType,
  CollectionRecord,
  EnrichedGame,
  FilterGroup,
  GameRecord,
  GameSnapshot,
  ResearchNoteRecord,
  SavedComparisonRecord,
  SavedFilterConfig,
  SortRule,
  UserPreferences,
  WatchlistEntry,
} from '../types/mt.ts';

function toGameRecord(row: typeof games.$inferSelect): GameRecord {
  return {
    id: row.id,
    universeId: row.universeId,
    rootPlaceId: row.rootPlaceId,
    name: row.name,
    description: row.description,
    creatorId: row.creatorId,
    creatorName: row.creatorName,
    creatorType: row.creatorType === 'Group' ? 'Group' : 'User',
    creatorGroupName: row.creatorGroupName,
    genre: row.genre,
    playing: row.playing,
    visits: row.visits,
    favorites: row.favorites,
    likes: row.likes,
    dislikes: row.dislikes,
    maxPlayers: row.maxPlayers,
    iconUrl: row.iconUrl,
    thumbnailUrl: row.thumbnailUrl,
    robloxUrl: row.robloxUrl,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    firstDiscoveredAt: row.firstDiscoveredAt.toISOString(),
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastMetadataSyncedAt: row.lastMetadataSyncedAt ? row.lastMetadataSyncedAt.toISOString() : null,
    trackingStatus:
      row.trackingStatus === 'paused' || row.trackingStatus === 'stale'
        ? row.trackingStatus
        : 'active',
    dataSource: row.dataSource === 'roblox_public_api' ? 'roblox_public_api' : 'seed_baseline',
  };
}

function toSnapshotRecord(row: typeof gameSnapshots.$inferSelect): GameSnapshot {
  return {
    id: row.id,
    gameId: row.gameId,
    universeId: row.universeId,
    ccu: row.ccu,
    visits: row.visits,
    favorites: row.favorites,
    likes: row.likes,
    dislikes: row.dislikes,
    collectedAt: row.collectedAt.toISOString(),
    collectionStatus:
      row.collectionStatus === 'partial' ||
      row.collectionStatus === 'unavailable' ||
      row.collectionStatus === 'suspect'
        ? row.collectionStatus
        : 'complete',
  };
}

export async function ensureSeededForWorkspace(userId: number): Promise<void> {
  try {
    const liveGames = await db
      .select({ id: games.id })
      .from(games)
      .where(eq(games.dataSource, 'roblox_public_api'))
      .limit(15);

    const bundle = buildSeedBundle();

    if (liveGames.length < 15) {
      // Automatically pull real live Roblox experiences from Explore API on initial workspace setup
      const liveCatalog = await fetchRobloxExploreCatalog(80);
      if (liveCatalog.games.length > 0) {
        // Remove synthetic seed_baseline rows so live Roblox catalog is clean and authentic
        await db.delete(games).where(eq(games.dataSource, 'seed_baseline'));
        await upsertRobloxGamesAndSnapshots(liveCatalog.games, userId);
      } else if (liveGames.length === 0) {
        // Fallback ONLY if Roblox APIs are unreachable
        const existingAny = await db.select({ id: games.id }).from(games).limit(1);
        if (existingAny.length === 0) {
          const insertedGames = await db
            .insert(games)
            .values(
              bundle.games.map((g) => ({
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
                createdAt: g.createdAt ? new Date(g.createdAt) : null,
                updatedAt: g.updatedAt ? new Date(g.updatedAt) : null,
                firstDiscoveredAt: new Date(g.firstDiscoveredAt),
                lastSyncedAt: g.lastSyncedAt ? new Date(g.lastSyncedAt) : null,
                lastMetadataSyncedAt: g.lastMetadataSyncedAt
                  ? new Date(g.lastMetadataSyncedAt)
                  : null,
                trackingStatus: g.trackingStatus,
                dataSource: g.dataSource,
              }))
            )
            .onConflictDoNothing({ target: games.universeId })
            .returning({ id: games.id, universeId: games.universeId });

          const realIdByUniverse = new Map(insertedGames.map((r) => [r.universeId, r.id]));
          const snapshotBatch = bundle.snapshots
            .map((s) => {
              const realGameId = realIdByUniverse.get(s.universeId);
              if (!realGameId) return null;
              return {
                gameId: realGameId,
                universeId: s.universeId,
                ccu: s.ccu,
                visits: s.visits,
                favorites: s.favorites,
                likes: s.likes,
                dislikes: s.dislikes,
                collectedAt: new Date(s.collectedAt),
                collectionStatus: s.collectionStatus,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          for (let i = 0; i < snapshotBatch.length; i += 200) {
            await db.insert(gameSnapshots).values(snapshotBatch.slice(i, i + 200));
          }
        }
      }
    }

    // Seed user-specific filter presets in 1 batch if user has none yet
    const existingFilters = await db
      .select({ id: savedFilters.id })
      .from(savedFilters)
      .where(eq(savedFilters.userId, userId))
      .limit(1);

    if (existingFilters.length === 0) {
      await db.insert(savedFilters).values(
        bundle.savedFilters.map((f) => ({
          userId,
          name: f.name,
          description: f.description,
          filterConfiguration: f.filterConfiguration,
          sortConfiguration: f.sortConfiguration,
          visibleColumns: f.visibleColumns,
          timePeriod: f.timePeriod,
        }))
      );
    }

    // Start Collections, Recently Viewed, Saved Comparisons, and Alert Rules cleanly empty
  } catch (error) {
    console.error('Database seeding failed:', error);
    throw new Error('Failed to initialize Yuzu workspace data.', { cause: error });
  }
}

export async function getAllEnrichedGames(): Promise<EnrichedGame[]> {
  try {
    const gameRows = await db
      .select()
      .from(games)
      .orderBy(sql`${games.playing} DESC NULLS LAST`);
    const snapRows = await db
      .select()
      .from(gameSnapshots)
      .orderBy(gameSnapshots.collectedAt);

    const snapsByGame = new Map<number, GameSnapshot[]>();
    for (const row of snapRows) {
      const list = snapsByGame.get(row.gameId) ?? [];
      list.push(toSnapshotRecord(row));
      snapsByGame.set(row.gameId, list);
    }

    return gameRows.map((g) => enrichGame(toGameRecord(g), snapsByGame.get(g.id) ?? []));
  } catch (error) {
    console.error('Failed to load enriched games:', error);
    throw new Error('Failed to retrieve indexed games.', { cause: error });
  }
}

export async function getGameDetailByUniverseId(universeId: number, userId: number) {
  try {
    const gameRows = await db
      .select()
      .from(games)
      .where(eq(games.universeId, universeId))
      .limit(1);
    const gameRow = gameRows[0];
    if (!gameRow) return null;

    const snaps = await db
      .select()
      .from(gameSnapshots)
      .where(eq(gameSnapshots.gameId, gameRow.id))
      .orderBy(gameSnapshots.collectedAt);

    const notes = await db
      .select()
      .from(researchNotes)
      .where(and(eq(researchNotes.gameId, gameRow.id), eq(researchNotes.userId, userId)))
      .orderBy(desc(researchNotes.createdAt));

    // Record recently viewed
    await db
      .insert(recentlyViewed)
      .values({ userId, gameId: gameRow.id, viewedAt: new Date() })
      .onConflictDoUpdate({
        target: [recentlyViewed.userId, recentlyViewed.gameId],
        set: { viewedAt: new Date() },
      });

    const enriched = enrichGame(
      toGameRecord(gameRow),
      snaps.map(toSnapshotRecord)
    );

    const mappedNotes: ResearchNoteRecord[] = notes.map((n) => ({
      id: n.id,
      gameId: n.gameId,
      content: n.content,
      category: n.category ?? 'General Observation',
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));

    return { game: enriched, notes: mappedNotes };
  } catch (error) {
    console.error('Failed to load game detail:', error);
    throw new Error('Failed to load game research data.', { cause: error });
  }
}

export async function upsertRobloxGamesAndSnapshots(
  fetched: RobloxFetchedGame[],
  userId?: number
): Promise<{ updatedCount: number; newAlerts: number }> {
  if (fetched.length === 0) return { updatedCount: 0, newAlerts: 0 };

  try {
    const now = new Date();
    // Deduplicate fetched entries by universeId to guarantee safe single-batch ON CONFLICT
    const dedupMap = new Map<number, RobloxFetchedGame>();
    for (const fg of fetched) {
      if (fg.universeId > 0) dedupMap.set(fg.universeId, fg);
    }
    const uniqueGames = Array.from(dedupMap.values());
    if (uniqueGames.length === 0) return { updatedCount: 0, newAlerts: 0 };

    // 1. Batched creator upsert
    const creatorMap = new Map<
      number,
      {
        creatorId: number;
        creatorName: string;
        creatorType: string;
        profileUrl: string;
        lastSyncedAt: Date;
      }
    >();
    for (const fg of uniqueGames) {
      if (fg.creatorId && fg.creatorId > 0) {
        creatorMap.set(fg.creatorId, {
          creatorId: fg.creatorId,
          creatorName: fg.creatorName,
          creatorType: fg.creatorType,
          profileUrl:
            fg.creatorType === 'Group'
              ? `https://www.roblox.com/groups/${fg.creatorId}`
              : `https://www.roblox.com/users/${fg.creatorId}/profile`,
          lastSyncedAt: now,
        });
      }
    }
    const creatorValues = Array.from(creatorMap.values());
    if (creatorValues.length > 0) {
      await db
        .insert(creators)
        .values(creatorValues)
        .onConflictDoUpdate({
          target: creators.creatorId,
          set: {
            creatorName: sql`excluded.creator_name`,
            lastSyncedAt: sql`excluded.last_synced_at`,
          },
        });
    }

    // 2. Fetch previous CCU values in 1 query for spike alert evaluation
    const universeIds = uniqueGames.map((g) => g.universeId);
    const prevRows = await db
      .select({ id: games.id, universeId: games.universeId, playing: games.playing })
      .from(games)
      .where(inArray(games.universeId, universeIds));
    const prevByUniverse = new Map(prevRows.map((r) => [r.universeId, r]));

    // 3. Batched games upsert
    const gameValues = uniqueGames.map((fg) => ({
      universeId: fg.universeId,
      rootPlaceId: fg.rootPlaceId,
      name: fg.name,
      description: fg.description,
      creatorId: fg.creatorId,
      creatorName: fg.creatorName,
      creatorType: fg.creatorType,
      creatorGroupName: fg.creatorGroupName,
      genre: fg.genre,
      playing: fg.playing !== null ? Math.min(2_147_483_647, Math.max(0, Math.round(fg.playing))) : null,
      visits: fg.visits,
      favorites: fg.favorites,
      likes: fg.likes,
      dislikes: fg.dislikes,
      maxPlayers:
        fg.maxPlayers !== null ? Math.min(2_147_483_647, Math.max(0, Math.round(fg.maxPlayers))) : null,
      iconUrl: fg.iconUrl,
      thumbnailUrl: fg.thumbnailUrl,
      robloxUrl: fg.robloxUrl,
      createdAt: fg.createdAt ? new Date(fg.createdAt) : null,
      updatedAt: fg.updatedAt ? new Date(fg.updatedAt) : null,
      firstDiscoveredAt: now,
      lastSyncedAt: now,
      lastMetadataSyncedAt: now,
      trackingStatus: 'active' as const,
      dataSource: 'roblox_public_api' as const,
    }));

    const upsertedRows = await db
      .insert(games)
      .values(gameValues)
      .onConflictDoUpdate({
        target: games.universeId,
        set: {
          rootPlaceId: sql`COALESCE(excluded.root_place_id, ${games.rootPlaceId})`,
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          creatorId: sql`excluded.creator_id`,
          creatorName: sql`excluded.creator_name`,
          creatorType: sql`excluded.creator_type`,
          creatorGroupName: sql`excluded.creator_group_name`,
          genre: sql`excluded.genre`,
          playing: sql`excluded.playing`,
          visits: sql`excluded.visits`,
          favorites: sql`excluded.favorites`,
          likes: sql`excluded.likes`,
          dislikes: sql`excluded.dislikes`,
          maxPlayers: sql`excluded.max_players`,
          iconUrl: sql`COALESCE(excluded.icon_url, ${games.iconUrl})`,
          thumbnailUrl: sql`COALESCE(excluded.thumbnail_url, ${games.thumbnailUrl})`,
          robloxUrl: sql`excluded.roblox_url`,
          updatedAt: sql`COALESCE(excluded.updated_at, ${games.updatedAt})`,
          lastSyncedAt: sql`excluded.last_synced_at`,
          lastMetadataSyncedAt: sql`excluded.last_metadata_synced_at`,
          trackingStatus: sql`excluded.tracking_status`,
          dataSource: sql`excluded.data_source`,
        },
      })
      .returning();

    const savedByUniverse = new Map(upsertedRows.map((r) => [r.universeId, r]));

    // Evaluate batch snapshot quality on multi-game polls (single-game manual lookups skip coverage checks)
    const batchQuality =
      uniqueGames.length >= 10
        ? evaluatePollBatchQuality(
            prevRows.map((r) => ({ universeId: r.universeId, playing: r.playing })),
            uniqueGames.map((fg) => ({ universeId: fg.universeId, playing: fg.playing })),
            { checkCoverage: prevRows.length >= 10 }
          )
        : { isSuspect: false, reason: null };

    // 4. Batched snapshot insert
    const snapshotRows = uniqueGames
      .map((fg) => {
        const savedGame = savedByUniverse.get(fg.universeId);
        if (!savedGame) return null;
        return {
          gameId: savedGame.id,
          universeId: fg.universeId,
          ccu:
            fg.playing !== null
              ? Math.min(2_147_483_647, Math.max(0, Math.round(fg.playing)))
              : null,
          visits: fg.visits,
          favorites: fg.favorites,
          likes: fg.likes,
          dislikes: fg.dislikes,
          collectedAt: now,
          collectionStatus: batchQuality.isSuspect ? 'suspect' : fg.collectionStatus,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (snapshotRows.length > 0) {
      await db.insert(gameSnapshots).values(snapshotRows);
    }

    // 5. Batched alert evaluation (skipped if the poll batch was marked suspect)
    const savedIds = upsertedRows.map((r) => r.id);
    let newAlerts = 0;
    if (!batchQuality.isSuspect && savedIds.length > 0) {
      const enabledAlerts = await db
        .select()
        .from(alerts)
        .where(
          userId
            ? and(inArray(alerts.gameId, savedIds), eq(alerts.enabled, true), eq(alerts.userId, userId))
            : and(inArray(alerts.gameId, savedIds), eq(alerts.enabled, true))
        );

      if (enabledAlerts.length > 0) {
        const savedById = new Map(upsertedRows.map((r) => [r.id, r]));
        const notifInserts: Array<{
          userId: number;
          alertId: number;
          gameId: number;
          message: string;
          metricValue: number | null;
        }> = [];
        const evalUpdates: Array<{
          id: number;
          evaluatedValue: number | null;
          conditionMet: boolean;
          triggered: boolean;
        }> = [];

        for (const al of enabledAlerts) {
          const savedGame = savedById.get(al.gameId);
          if (!savedGame) continue;
          const fg = dedupMap.get(savedGame.universeId);
          if (!fg) continue;
          const prev = prevByUniverse.get(savedGame.universeId);

          let metricVal: number | null = fg.playing;
          let unit = 'CCU';
          if (al.alertType === 'favorites_milestone') {
            metricVal = fg.favorites;
            unit = 'favorites';
          } else if (al.alertType === 'ccu_spike' || al.alertType === 'ccu_drop') {
            metricVal =
              prev?.playing && fg.playing !== null && prev.playing > 0
                ? ((fg.playing - prev.playing) / prev.playing) * 100
                : null;
            unit = '% CCU';
          }

          const evalRes = evaluateAlertCrossing({
            alertType: al.alertType as AlertType,
            threshold: al.threshold,
            prevConditionMet: al.lastConditionMet ?? false,
            nextMetricValue: metricVal,
          });

          evalUpdates.push({
            id: al.id,
            evaluatedValue: evalRes.evaluatedValue !== null ? Math.round(evalRes.evaluatedValue) : null,
            conditionMet: evalRes.nextConditionMet,
            triggered: evalRes.crossed,
          });

          if (evalRes.crossed) {
            const ruleName = getAlertRuleName({
              alertType: al.alertType as AlertType,
              threshold: al.threshold,
            });
            const triggeredMessage = formatThresholdAlertText({
              gameName: fg.name,
              threshold: al.threshold,
              unit,
              ruleName,
            });
            notifInserts.push({
              userId: al.userId,
              alertId: al.id,
              gameId: savedGame.id,
              message: triggeredMessage,
              metricValue: metricVal !== null ? Math.round(metricVal) : null,
            });
          }
        }

        for (const u of evalUpdates) {
          await db
            .update(alerts)
            .set({
              lastEvaluatedValue: u.evaluatedValue,
              lastConditionMet: u.conditionMet,
              lastEvaluatedAt: now,
              ...(u.triggered ? { lastTriggeredAt: now } : {}),
            })
            .where(eq(alerts.id, u.id));
        }

        if (notifInserts.length > 0) {
          await db.insert(alertNotifications).values(notifInserts);
          newAlerts = notifInserts.length;
        }
      }
    }

    return { updatedCount: upsertedRows.length, newAlerts };
  } catch (error) {
    console.error('Failed to upsert Roblox games:', error);
    throw new Error('Failed to save synced Roblox experiences.', { cause: error });
  }
}

export async function getUserWorkspaceData(userId: number) {
  try {
    const [
      settingsRows,
      watchlistRows,
      collectionRows,
      filterRows,
      alertRows,
      notifRows,
      recentRows,
      noteRows,
      compRows,
    ] = await Promise.all([
      db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1),
      db.select().from(watchlists).where(eq(watchlists.userId, userId)).orderBy(desc(watchlists.addedAt)),
      db.select().from(collections).where(eq(collections.userId, userId)).orderBy(desc(collections.updatedAt)),
      db.select().from(savedFilters).where(eq(savedFilters.userId, userId)).orderBy(desc(savedFilters.updatedAt)),
      db.select().from(alerts).where(eq(alerts.userId, userId)).orderBy(desc(alerts.createdAt)),
      db
        .select()
        .from(alertNotifications)
        .where(eq(alertNotifications.userId, userId))
        .orderBy(desc(alertNotifications.createdAt))
        .limit(40),
      db
        .select()
        .from(recentlyViewed)
        .where(eq(recentlyViewed.userId, userId))
        .orderBy(desc(recentlyViewed.viewedAt))
        .limit(30),
      db
        .select()
        .from(researchNotes)
        .where(eq(researchNotes.userId, userId))
        .orderBy(desc(researchNotes.createdAt)),
      db
        .select()
        .from(savedComparisons)
        .where(eq(savedComparisons.userId, userId))
        .orderBy(desc(savedComparisons.createdAt)),
    ]);

    const userColIds = collectionRows.map((c) => c.id);
    const collectionGameRows =
      userColIds.length > 0
        ? await db
            .select()
            .from(collectionGames)
            .where(inArray(collectionGames.collectionId, userColIds))
        : [];

    const itemsByCol = new Map<number, CollectionRecord['items']>();
    for (const item of collectionGameRows) {
      const list = itemsByCol.get(item.collectionId) ?? [];
      list.push({
        id: item.id,
        gameId: item.gameId,
        privateNote: item.privateNote,
        addedAt: item.addedAt.toISOString(),
      });
      itemsByCol.set(item.collectionId, list);
    }

    const mappedCollections: CollectionRecord[] = collectionRows.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      tags: Array.isArray(c.tags) ? c.tags : [],
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      items: itemsByCol.get(c.id) ?? [],
    }));

    const mappedWatchlist: WatchlistEntry[] = watchlistRows.map((w) => ({
      id: w.id,
      gameId: w.gameId,
      addedAt: w.addedAt.toISOString(),
    }));

    const mappedFilters: SavedFilterConfig[] = filterRows.map((f) => ({
      id: f.id,
      name: f.name,
      description: f.description,
      filterConfiguration: f.filterConfiguration as FilterGroup,
      sortConfiguration: f.sortConfiguration as SortRule[],
      visibleColumns: Array.isArray(f.visibleColumns) ? (f.visibleColumns as string[]) : null,
      timePeriod: f.timePeriod ?? '7d',
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    }));

    const mappedAlerts: AlertRule[] = alertRows.map((a) => ({
      id: a.id,
      gameId: a.gameId,
      alertType: a.alertType as AlertType,
      threshold: a.threshold,
      enabled: a.enabled,
      lastTriggeredAt: a.lastTriggeredAt ? a.lastTriggeredAt.toISOString() : null,
      lastEvaluatedValue: a.lastEvaluatedValue ?? null,
      lastConditionMet: a.lastConditionMet ?? null,
      lastEvaluatedAt: a.lastEvaluatedAt ? a.lastEvaluatedAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    }));

    const mappedNotifs: AlertNotificationRecord[] = notifRows.map((n) => ({
      id: n.id,
      alertId: n.alertId,
      gameId: n.gameId,
      message: n.message,
      metricValue: n.metricValue,
      isRead: n.isRead,
      createdAt: n.createdAt.toISOString(),
    }));

    const mappedNotes: ResearchNoteRecord[] = noteRows.map((n) => ({
      id: n.id,
      gameId: n.gameId,
      content: n.content,
      category: n.category ?? 'General Observation',
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));

    const mappedComparisons: SavedComparisonRecord[] = compRows.map((c) => ({
      id: c.id,
      name: c.name,
      gameIds: Array.isArray(c.gameIds) ? c.gameIds : [],
      createdAt: c.createdAt.toISOString(),
    }));

    const setting = settingsRows[0];
    const theme = setting?.theme === 'dark' ? 'dark' : 'light';
    const preferences: UserPreferences = {
      ...DEFAULT_USER_PREFERENCES,
      ...((setting?.preferences as Partial<UserPreferences>) ?? {}),
    };

    return {
      theme,
      preferences,
      watchlist: mappedWatchlist,
      collections: mappedCollections,
      savedFilters: mappedFilters,
      alerts: mappedAlerts,
      notifications: mappedNotifs,
      recentlyViewedGameIds: recentRows.map((r) => ({
        gameId: r.gameId,
        viewedAt: r.viewedAt.toISOString(),
      })),
      notes: mappedNotes,
      savedComparisons: mappedComparisons,
    };
  } catch (error) {
    console.error('Failed to load workspace data:', error);
    throw new Error('Failed to load workspace preferences and collections.', { cause: error });
  }
}

export async function toggleWatchlistItem(userId: number, gameId: number): Promise<{ watched: boolean }> {
  try {
    const existing = await db
      .select()
      .from(watchlists)
      .where(and(eq(watchlists.userId, userId), eq(watchlists.gameId, gameId)))
      .limit(1);

    if (existing[0]) {
      await db.delete(watchlists).where(eq(watchlists.id, existing[0].id));
      return { watched: false };
    }
    await db.insert(watchlists).values({ userId, gameId });
    return { watched: true };
  } catch (error) {
    console.error('Watchlist toggle error:', error);
    throw new Error('Failed to update watchlist.', { cause: error });
  }
}

export async function createCollection(
  userId: number,
  name: string,
  description: string | null,
  tags: string[]
) {
  try {
    const rows = await db
      .insert(collections)
      .values({ userId, name, description, tags })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Create collection error:', error);
    throw new Error('Failed to create collection.', { cause: error });
  }
}

export async function deleteCollection(userId: number, collectionId: number) {
  try {
    await db
      .delete(collections)
      .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)));
  } catch (error) {
    console.error('Delete collection error:', error);
    throw new Error('Failed to delete collection.', { cause: error });
  }
}

export async function addGameToCollection(
  userId: number,
  collectionId: number,
  gameId: number,
  privateNote?: string | null
) {
  try {
    const owned = await db
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
      .limit(1);
    if (!owned[0]) throw new Error('Collection not found.');

    await db
      .insert(collectionGames)
      .values({ collectionId, gameId, privateNote: privateNote ?? null })
      .onConflictDoUpdate({
        target: [collectionGames.collectionId, collectionGames.gameId],
        set: { privateNote: privateNote ?? null },
      });
    await db.update(collections).set({ updatedAt: new Date() }).where(eq(collections.id, collectionId));
  } catch (error) {
    console.error('Add game to collection error:', error);
    throw new Error('Failed to add game to collection.', { cause: error });
  }
}

export async function removeGameFromCollection(
  userId: number,
  collectionId: number,
  gameId: number
) {
  try {
    const owned = await db
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.id, collectionId), eq(collections.userId, userId)))
      .limit(1);
    if (!owned[0]) throw new Error('Collection not found.');

    await db
      .delete(collectionGames)
      .where(and(eq(collectionGames.collectionId, collectionId), eq(collectionGames.gameId, gameId)));
  } catch (error) {
    console.error('Remove game from collection error:', error);
    throw new Error('Failed to remove game from collection.', { cause: error });
  }
}

export async function saveFilterPreset(
  userId: number,
  payload: {
    id?: number;
    name: string;
    description?: string | null;
    filterConfiguration: FilterGroup;
    sortConfiguration: SortRule[];
    visibleColumns?: string[] | null;
    timePeriod?: string;
  }
) {
  try {
    if (payload.id) {
      const updated = await db
        .update(savedFilters)
        .set({
          name: payload.name,
          description: payload.description ?? null,
          filterConfiguration: payload.filterConfiguration,
          sortConfiguration: payload.sortConfiguration,
          visibleColumns: payload.visibleColumns ?? null,
          timePeriod: payload.timePeriod ?? '7d',
          updatedAt: new Date(),
        })
        .where(and(eq(savedFilters.id, payload.id), eq(savedFilters.userId, userId)))
        .returning();
      return updated[0];
    }
    const created = await db
      .insert(savedFilters)
      .values({
        userId,
        name: payload.name,
        description: payload.description ?? null,
        filterConfiguration: payload.filterConfiguration,
        sortConfiguration: payload.sortConfiguration,
        visibleColumns: payload.visibleColumns ?? null,
        timePeriod: payload.timePeriod ?? '7d',
      })
      .returning();
    return created[0];
  } catch (error) {
    console.error('Save filter preset error:', error);
    throw new Error('Failed to save custom analysis.', { cause: error });
  }
}

export async function deleteFilterPreset(userId: number, id: number) {
  try {
    await db
      .delete(savedFilters)
      .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)));
  } catch (error) {
    console.error('Delete filter preset error:', error);
    throw new Error('Failed to delete saved analysis.', { cause: error });
  }
}

export async function createResearchNote(
  userId: number,
  gameId: number,
  content: string,
  category: string
) {
  try {
    const rows = await db
      .insert(researchNotes)
      .values({ userId, gameId, content, category })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Create research note error:', error);
    throw new Error('Failed to save research note.', { cause: error });
  }
}

export async function deleteResearchNote(userId: number, id: number) {
  try {
    await db
      .delete(researchNotes)
      .where(and(eq(researchNotes.id, id), eq(researchNotes.userId, userId)));
  } catch (error) {
    console.error('Delete research note error:', error);
    throw new Error('Failed to delete research note.', { cause: error });
  }
}

export async function createAlertRule(
  userId: number,
  gameId: number,
  alertType: AlertType,
  threshold: number
) {
  try {
    const [gameRow] = await db
      .select({ playing: games.playing, favorites: games.favorites })
      .from(games)
      .where(eq(games.id, gameId))
      .limit(1);
    const initialVal =
      alertType === 'favorites_milestone'
        ? gameRow?.favorites ?? null
        : alertType === 'ccu_above' || alertType === 'ccu_below' || alertType === 'new_peak'
        ? gameRow?.playing ?? null
        : null;
    const initialMet = isAlertConditionMet(alertType, threshold, initialVal);
    const now = new Date();
    const rows = await db
      .insert(alerts)
      .values({
        userId,
        gameId,
        alertType,
        threshold,
        enabled: true,
        lastEvaluatedValue: initialVal,
        lastConditionMet: initialMet,
        lastEvaluatedAt: now,
      })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Create alert error:', error);
    throw new Error('Failed to create alert rule.', { cause: error });
  }
}

export async function toggleAlertRule(userId: number, id: number, enabled: boolean) {
  try {
    await db
      .update(alerts)
      .set({ enabled })
      .where(and(eq(alerts.id, id), eq(alerts.userId, userId)));
  } catch (error) {
    console.error('Toggle alert error:', error);
    throw new Error('Failed to update alert rule.', { cause: error });
  }
}

export async function deleteAlertRule(userId: number, id: number) {
  try {
    await db.delete(alerts).where(and(eq(alerts.id, id), eq(alerts.userId, userId)));
  } catch (error) {
    console.error('Delete alert error:', error);
    throw new Error('Failed to delete alert rule.', { cause: error });
  }
}

export async function markNotificationsRead(userId: number, ids?: number[]) {
  try {
    if (ids && ids.length > 0) {
      await db
        .update(alertNotifications)
        .set({ isRead: true })
        .where(and(eq(alertNotifications.userId, userId), inArray(alertNotifications.id, ids)));
    } else {
      await db
        .update(alertNotifications)
        .set({ isRead: true })
        .where(eq(alertNotifications.userId, userId));
    }
  } catch (error) {
    console.error('Mark notifications read error:', error);
    throw new Error('Failed to mark notifications as read.', { cause: error });
  }
}

export async function saveComparisonPreset(userId: number, name: string, gameIds: number[]) {
  try {
    const rows = await db
      .insert(savedComparisons)
      .values({ userId, name, gameIds })
      .returning();
    return rows[0];
  } catch (error) {
    console.error('Save comparison error:', error);
    throw new Error('Failed to save comparison.', { cause: error });
  }
}

export async function deleteComparisonPreset(userId: number, id: number) {
  try {
    await db
      .delete(savedComparisons)
      .where(and(eq(savedComparisons.id, id), eq(savedComparisons.userId, userId)));
  } catch (error) {
    console.error('Delete comparison error:', error);
    throw new Error('Failed to delete comparison.', { cause: error });
  }
}

export async function updateUserSettings(
  userId: number,
  theme: 'dark' | 'light',
  preferences: UserPreferences
) {
  try {
    await db
      .insert(userSettings)
      .values({ userId, theme, preferences, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { theme, preferences, updatedAt: new Date() },
      });
  } catch (error) {
    console.error('Update user settings error:', error);
    throw new Error('Failed to update workspace settings.', { cause: error });
  }
}
