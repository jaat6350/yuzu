import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('analyst'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const creators = pgTable('creators', {
  id: serial('id').primaryKey(),
  creatorId: bigint('creator_id', { mode: 'number' }).notNull().unique(),
  creatorName: text('creator_name').notNull(),
  creatorType: text('creator_type').notNull().default('User'), // 'User' | 'Group'
  profileUrl: text('profile_url'),
  hasVerifiedBadge: boolean('has_verified_badge').default(false),
  lastSyncedAt: timestamp('last_synced_at').defaultNow(),
});

export const games = pgTable(
  'games',
  {
    id: serial('id').primaryKey(),
    universeId: bigint('universe_id', { mode: 'number' }).notNull().unique(),
    rootPlaceId: bigint('root_place_id', { mode: 'number' }),
    name: text('name').notNull(),
    description: text('description'),
    creatorId: bigint('creator_id', { mode: 'number' }),
    creatorName: text('creator_name').notNull(),
    creatorType: text('creator_type').notNull().default('User'),
    creatorGroupName: text('creator_group_name'),
    genre: text('genre').notNull().default('All'),
    playing: integer('playing'),
    visits: bigint('visits', { mode: 'number' }),
    favorites: bigint('favorites', { mode: 'number' }),
    likes: bigint('likes', { mode: 'number' }),
    dislikes: bigint('dislikes', { mode: 'number' }),
    maxPlayers: integer('max_players'),
    iconUrl: text('icon_url'),
    thumbnailUrl: text('thumbnail_url'),
    robloxUrl: text('roblox_url').notNull(),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
    firstDiscoveredAt: timestamp('first_discovered_at').defaultNow().notNull(),
    lastSyncedAt: timestamp('last_synced_at').defaultNow(),
    lastMetadataSyncedAt: timestamp('last_metadata_synced_at'),
    trackingStatus: text('tracking_status').notNull().default('active'), // 'active' | 'paused' | 'stale'
    dataSource: text('data_source').notNull().default('roblox_public_api'),
  },
  (table) => [
    index('games_name_idx').on(table.name),
    index('games_genre_idx').on(table.genre),
    index('games_playing_idx').on(table.playing),
    index('games_visits_idx').on(table.visits),
    index('games_creator_name_idx').on(table.creatorName),
  ]
);

export const gameSnapshots = pgTable(
  'game_snapshots',
  {
    id: serial('id').primaryKey(),
    gameId: integer('game_id')
      .references(() => games.id, { onDelete: 'cascade' })
      .notNull(),
    universeId: bigint('universe_id', { mode: 'number' }).notNull(),
    ccu: integer('ccu'),
    visits: bigint('visits', { mode: 'number' }),
    favorites: bigint('favorites', { mode: 'number' }),
    likes: bigint('likes', { mode: 'number' }),
    dislikes: bigint('dislikes', { mode: 'number' }),
    collectedAt: timestamp('collected_at').defaultNow().notNull(),
    collectionStatus: text('collection_status').notNull().default('complete'), // 'complete' | 'partial' | 'unavailable'
  },
  (table) => [
    index('snapshots_universe_collected_idx').on(table.universeId, table.collectedAt),
    index('snapshots_game_collected_idx').on(table.gameId, table.collectedAt),
  ]
);

export const savedFilters = pgTable('saved_filters', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description'),
  filterConfiguration: jsonb('filter_configuration').notNull(),
  sortConfiguration: jsonb('sort_configuration').notNull(),
  visibleColumns: jsonb('visible_columns'),
  timePeriod: text('time_period').default('7d'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const watchlists = pgTable(
  'watchlists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    gameId: integer('game_id')
      .references(() => games.id, { onDelete: 'cascade' })
      .notNull(),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('watchlists_user_game_uidx').on(table.userId, table.gameId)]
);

export const collections = pgTable('collections', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description'),
  tags: jsonb('tags').$type<string[]>().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const collectionGames = pgTable(
  'collection_games',
  {
    id: serial('id').primaryKey(),
    collectionId: integer('collection_id')
      .references(() => collections.id, { onDelete: 'cascade' })
      .notNull(),
    gameId: integer('game_id')
      .references(() => games.id, { onDelete: 'cascade' })
      .notNull(),
    privateNote: text('private_note'),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('collection_games_uidx').on(table.collectionId, table.gameId)]
);

export const researchNotes = pgTable('research_notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  gameId: integer('game_id')
    .references(() => games.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  category: text('category').default('General Observation'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const alerts = pgTable('alerts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  gameId: integer('game_id')
    .references(() => games.id, { onDelete: 'cascade' })
    .notNull(),
  alertType: text('alert_type').notNull(), // 'ccu_above' | 'ccu_below' | 'growth_above' | 'new_peak' | 'ccu_spike' | 'ccu_drop' | 'favorites_milestone'
  threshold: bigint('threshold', { mode: 'number' }).notNull(),
  enabled: boolean('enabled').notNull().default(true),
  lastTriggeredAt: timestamp('last_triggered_at'),
  lastEvaluatedValue: bigint('last_evaluated_value', { mode: 'number' }),
  lastConditionMet: boolean('last_condition_met'),
  lastEvaluatedAt: timestamp('last_evaluated_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const alertNotifications = pgTable('alert_notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  alertId: integer('alert_id').references(() => alerts.id, { onDelete: 'set null' }),
  gameId: integer('game_id')
    .references(() => games.id, { onDelete: 'cascade' })
    .notNull(),
  message: text('message').notNull(),
  metricValue: bigint('metric_value', { mode: 'number' }),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recentlyViewed = pgTable(
  'recently_viewed',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    gameId: integer('game_id')
      .references(() => games.id, { onDelete: 'cascade' })
      .notNull(),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('recently_viewed_user_game_uidx').on(table.userId, table.gameId)]
);

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  theme: text('theme').notNull().default('light'),
  preferences: jsonb('preferences').notNull().default({}),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const savedComparisons = pgTable('saved_comparisons', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  gameIds: jsonb('game_ids').$type<number[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const scoutAccounts = pgTable(
  'scout_accounts',
  {
    id: serial('id').primaryKey(),
    username: text('username').notNull().unique(),
    password: text('password').notNull(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('scout'),
    isMaster: boolean('is_master').notNull().default(false),
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    lastLoginAt: timestamp('last_login_at'),
    createdBy: text('created_by').default('system'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('scout_accounts_username_idx').on(table.username)]
);

export const scoutActivities = pgTable(
  'scout_activities',
  {
    id: serial('id').primaryKey(),
    scoutId: integer('scout_id').references(() => scoutAccounts.id, { onDelete: 'cascade' }),
    username: text('username').notNull(),
    actionType: text('action_type').notNull(),
    actionSummary: text('action_summary').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('scout_activities_username_idx').on(table.username),
    index('scout_activities_created_at_idx').on(table.createdAt),
  ]
);

// Relations
export const gamesRelations = relations(games, ({ many }) => ({
  snapshots: many(gameSnapshots),
  watchlists: many(watchlists),
  collectionGames: many(collectionGames),
  researchNotes: many(researchNotes),
  alerts: many(alerts),
}));

export const gameSnapshotsRelations = relations(gameSnapshots, ({ one }) => ({
  game: one(games, {
    fields: [gameSnapshots.gameId],
    references: [games.id],
  }),
}));

export const collectionsRelations = relations(collections, ({ many }) => ({
  items: many(collectionGames),
}));

export const collectionGamesRelations = relations(collectionGames, ({ one }) => ({
  collection: one(collections, {
    fields: [collectionGames.collectionId],
    references: [collections.id],
  }),
  game: one(games, {
    fields: [collectionGames.gameId],
    references: [games.id],
  }),
}));
