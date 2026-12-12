export type DataSourceType = 'roblox_public_api' | 'seed_baseline';
export type CollectionStatus = 'complete' | 'partial' | 'suspect' | 'unavailable';
export type DataFreshness = 'live' | 'recent' | 'historical' | 'stale' | 'unavailable';

export interface GameRecord {
  id: number;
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
  firstDiscoveredAt: string;
  lastSyncedAt: string | null;
  lastMetadataSyncedAt: string | null;
  trackingStatus: 'active' | 'paused' | 'stale';
  dataSource: DataSourceType;
}

export interface GameSnapshot {
  id: number;
  gameId: number;
  universeId: number;
  ccu: number | null;
  visits: number | null;
  favorites: number | null;
  likes: number | null;
  dislikes: number | null;
  collectedAt: string;
  collectionStatus: CollectionStatus;
  suspectReason?: string | null;
}

export interface CalculatedMetrics {
  likeRatio: number | null; // 0-100 percentage
  favoritesToVisitsRatio: number | null; // percentage
  visitToCcuRatio: number | null;
  ccuChange24h: number | null;
  ccuGrowthPct24h: number | null;
  ccuChange7d: number | null;
  ccuGrowthPct7d: number | null;
  ccuChange30d: number | null;
  ccuGrowthPct30d: number | null;
  ccuChange10m: number | null;
  ccuGrowthPct10m: number | null;
  ccuChange30m: number | null;
  ccuGrowthPct30m: number | null;
  ccuChange1h: number | null;
  ccuGrowthPct1h: number | null;
  ccuChange6h: number | null;
  ccuGrowthPct6h: number | null;
  estimatedDailyVisitGrowth: number | null;
  estimatedWeeklyVisitGrowth: number | null;
  favoritesGrowth7dPct: number | null;
  peakCcu: number | null;
  avgCcu: number | null;
  minCcu: number | null;
  ccuVolatility: number | null; // coefficient of variation %
  growthConsistency: number | null; // 0-100 % of positive intervals
  growthAcceleration: number | null; // 24h growth % minus prior 24h growth %
  daysTracked: number;
  snapshotCount: number;
  positiveGrowthPeriods: number;
  negativeGrowthPeriods: number;
  consistencyIntervals: number;
  dataFreshness: DataFreshness;
  hasDataGaps: boolean;
}

export interface RobloxGamePass {
  id: number;
  name: string;
  price: number | null;
  isForSale: boolean;
  description: string | null;
}

export interface RobloxBadge {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
  awardedCount: number | null;
  pastDayAwardedCount: number | null;
  winRatePercentage: number | null;
}

export interface RobloxUniversePlace {
  id: number;
  name: string;
  description: string | null;
  isRootPlace: boolean;
}

export interface RobloxCreatorProfile {
  id: number;
  name: string;
  type: 'User' | 'Group';
  description: string | null;
  memberCount: number | null;
  hasVerifiedBadge: boolean;
  ownerName: string | null;
  shoutText: string | null;
  createdAt: string | null;
}

export interface RobloxDeepDetails {
  universeId: number;
  favoritesCount: number | null;
  galleryUrls: string[];
  gamePasses: RobloxGamePass[];
  badges: RobloxBadge[];
  places: RobloxUniversePlace[];
  creatorProfile: RobloxCreatorProfile | null;
  fetchedAt: string;
}

export interface EnrichedGame extends GameRecord {
  metrics: CalculatedMetrics;
  snapshots?: GameSnapshot[];
}

export type HiddenGemCategory =
  | 'All Gems'
  | 'Underrated Games'
  | 'Rising Stars'
  | 'Small but Strong'
  | 'Breakout Potential'
  | 'High CCU, Low Visits'
  | 'Recently Discovered'
  | 'Returning Hits'
  | 'Sleeping Giants';

export interface HiddenGemWeights {
  growth: number;
  engagement: number;
  consistency: number;
  ccuToVisits: number;
  recentActivity: number;
  historical: number;
}

export interface HiddenGemResult {
  game: EnrichedGame;
  overallScore: number;
  growthScore: number;
  engagementScore: number;
  consistencyScore: number;
  ccuToVisitsScore: number;
  recentActivityScore: number;
  historicalScore: number;
  scoreFormula: string;
  isLimitedData?: boolean;
  dataConfidence: number; // kept for backwards compatibility; not displayed as synthetic %
  visitsPerCcu: number | null;
  ccuRank: number | null;
  originalityScore: number; // deprecated
  isUniqueConcept: boolean; // deprecated
  conceptSummary: string; // deprecated
  categories: HiddenGemCategory[];
  signals: string[];
  reasons: string[];
}

export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'between'
  | 'not_between'
  | 'contains'
  | 'not_contains'
  | 'is_available'
  | 'is_unavailable';

export type MetricFieldKey =
  | 'playing'
  | 'peakCcu'
  | 'avgCcu'
  | 'minCcu'
  | 'ccuChange24h'
  | 'ccuGrowthPct24h'
  | 'ccuGrowthPct7d'
  | 'ccuGrowthPct30d'
  | 'visits'
  | 'visitToCcuRatio'
  | 'estimatedDailyVisitGrowth'
  | 'estimatedWeeklyVisitGrowth'
  | 'favorites'
  | 'likes'
  | 'likeRatio'
  | 'favoritesToVisitsRatio'
  | 'ccuVolatility'
  | 'growthConsistency'
  | 'daysTracked'
  | 'positiveGrowthPeriods'
  | 'negativeGrowthPeriods'
  | 'maxPlayers'
  | 'genre'
  | 'creatorName'
  | 'creatorType'
  | 'name'
  | 'description'
  | 'createdAt'
  | 'updatedAt';

export interface FilterCondition {
  id: string;
  type: 'condition';
  field: MetricFieldKey;
  operator: FilterOperator;
  value: string;
  valueTo?: string;
  negate?: boolean;
}

export interface FilterGroup {
  id: string;
  type: 'group';
  logic: 'AND' | 'OR';
  negate?: boolean;
  children: Array<FilterCondition | FilterGroup>;
}

export interface SortRule {
  field: MetricFieldKey;
  direction: 'asc' | 'desc';
}

export interface SavedFilterConfig {
  id: number;
  name: string;
  description: string | null;
  filterConfiguration: FilterGroup;
  sortConfiguration: SortRule[];
  visibleColumns?: string[] | null;
  timePeriod: string;
  isTemplate?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type TrendingCategory =
  | 'Trending Now'
  | 'Fastest Growing'
  | 'Biggest CCU Increase'
  | 'Highest CCU'
  | 'New Trending Games'
  | 'Rising Small Games'
  | 'Returning Popular Games'
  | 'Most Consistent Growth';

export type TrendingWindow = '10m' | '30m' | '1h' | '6h' | '24h' | '7d' | '30d';

export interface CollectionRecord {
  id: number;
  name: string;
  description: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: number;
    gameId: number;
    privateNote: string | null;
    addedAt: string;
  }>;
}

export interface WatchlistEntry {
  id: number;
  gameId: number;
  addedAt: string;
}

export interface ResearchNoteRecord {
  id: number;
  gameId: number;
  content: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export type AlertType =
  | 'ccu_above'
  | 'ccu_below'
  | 'growth_above'
  | 'new_peak'
  | 'ccu_spike'
  | 'ccu_drop'
  | 'favorites_milestone';

export interface AlertRule {
  id: number;
  gameId: number;
  alertType: AlertType;
  threshold: number;
  enabled: boolean;
  lastTriggeredAt: string | null;
  lastEvaluatedValue?: number | null;
  lastConditionMet?: boolean | null;
  lastEvaluatedAt?: string | null;
  createdAt: string;
}

export interface AlertNotificationRecord {
  id: number;
  alertId: number | null;
  gameId: number;
  message: string;
  metricValue: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface SavedComparisonRecord {
  id: number;
  name: string;
  gameIds: number[];
  createdAt: string;
}

export interface UserPreferences {
  ccuIntervalMinutes: number;
  visitsIntervalHours: number;
  metadataIntervalHours: number;
  hiddenGemWeights: HiddenGemWeights;
  overviewWidgets: {
    activeLeaders: boolean;
    ccuTrajectory: boolean;
    genreShare: boolean;
    thresholdAlerts: boolean;
    snapshotFeed: boolean;
    // Legacy keys kept optional for backward-compatible stored prefs
    topByCcu?: boolean;
    fastestGrowing?: boolean;
    newlyDiscovered?: boolean;
    hiddenGems?: boolean;
    trendingCategories?: boolean;
    recentlyUpdated?: boolean;
  };
}

export type NavSection =
  | 'overview'
  | 'discover'
  | 'analyze'
  | 'hidden-gems'
  | 'trending'
  | 'database'
  | 'compare'
  | 'watchlist'
  | 'collections'
  | 'recently-viewed'
  | 'settings'
  | 'game-detail'
  | 'scouts'
  | 'privacy'
  | 'terms';

export interface ScoutAccount {
  id: number;
  username: string;
  displayName: string;
  role: 'lead_scout' | 'scout' | 'senior_scout' | 'analyst';
  isMaster: boolean;
  status: 'active' | 'suspended';
  notes: string | null;
  lastLoginAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScoutActivity {
  id: number;
  scoutId?: number | null;
  username: string;
  actionType:
    | 'login'
    | 'logout'
    | 'search'
    | 'view_game'
    | 'watchlist_toggle'
    | 'create_collection'
    | 'add_to_collection'
    | 'save_filter'
    | 'save_comparison'
    | 'save_settings'
    | 'save_note'
    | 'delete_note'
    | 'alert_create'
    | 'alert_update'
    | 'alert_delete'
    | 'snapshot_run'
    | 'priority_search'
    | 'create_scout'
    | 'edit_scout'
    | 'reset_password'
    | 'delete_scout';
  actionSummary: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

