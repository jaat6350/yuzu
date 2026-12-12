import type {
  CollectionRecord,
  FilterGroup,
  GameRecord,
  GameSnapshot,
  SavedFilterConfig,
  SortRule,
  UserPreferences,
} from '../types/mt';
import { DEFAULT_HIDDEN_GEM_WEIGHTS } from './analytics';
import { REAL_ROBLOX_CATALOG } from './real-catalog';

export interface SeedBundle {
  games: GameRecord[];
  snapshots: GameSnapshot[];
  savedFilters: Omit<SavedFilterConfig, 'id' | 'createdAt' | 'updatedAt'>[];
  collections: Array<{ name: string; description: string; tags: string[]; universeIds: number[] }>;
  watchlistUniverseIds: number[];
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  ccuIntervalMinutes: 10,
  visitsIntervalHours: 2,
  metadataIntervalHours: 12,
  hiddenGemWeights: DEFAULT_HIDDEN_GEM_WEIGHTS,
  overviewWidgets: {
    activeLeaders: true,
    ccuTrajectory: true,
    genreShare: true,
    thresholdAlerts: true,
    snapshotFeed: true,
  },
};

interface SeedSpec {
  universeId: number;
  rootPlaceId: number;
  name: string;
  description: string;
  creatorId: number;
  creatorName: string;
  creatorType: 'User' | 'Group';
  creatorGroupName: string | null;
  genre: string;
  ccu: number | null;
  visits: number | null;
  favorites: number | null;
  likes: number | null;
  dislikes: number | null;
  maxPlayers: number;
  createdDaysAgo: number;
  updatedDaysAgo: number;
  discoveredDaysAgo: number;
  syncedMinutesAgo: number;
  trajectory: 'surging' | 'steady_up' | 'breakout' | 'stable' | 'recovering' | 'sleeping' | 'declining' | 'gapped';
}

const SEED_SPECS: SeedSpec[] = [
  {
    universeId: 994732206,
    rootPlaceId: 2753915549,
    name: 'Blox Fruits',
    description: 'Sail across vast oceans, master elemental fruits, and battle formidable bosses.',
    creatorId: 4372130,
    creatorName: 'Gamer Robot Inc',
    creatorType: 'Group',
    creatorGroupName: 'Gamer Robot Inc',
    genre: 'RPG',
    ccu: 412800,
    visits: 42_850_000_000,
    favorites: 14_900_000,
    likes: 7_920_000,
    dislikes: 540_000,
    maxPlayers: 12,
    createdDaysAgo: 2100,
    updatedDaysAgo: 2,
    discoveredDaysAgo: 90,
    syncedMinutesAgo: 4,
    trajectory: 'stable',
  },
  {
    universeId: 1686885941,
    rootPlaceId: 4924922222,
    name: 'Brookhaven RP',
    description: 'Roleplay in a sprawling modern town with customizable homes, vehicles, and jobs.',
    creatorId: 5831942,
    creatorName: 'Wolfpaq',
    creatorType: 'User',
    creatorGroupName: null,
    genre: 'Roleplay',
    ccu: 368400,
    visits: 58_200_000_000,
    favorites: 24_100_000,
    likes: 6_410_000,
    dislikes: 910_000,
    maxPlayers: 22,
    createdDaysAgo: 1700,
    updatedDaysAgo: 5,
    discoveredDaysAgo: 90,
    syncedMinutesAgo: 6,
    trajectory: 'stable',
  },
  {
    universeId: 6035872082,
    rootPlaceId: 17625359962,
    name: 'RIVALS',
    description: 'Fast-paced 1v1 to 5v5 arena tactical shooter with ranked duel ladders and weapon mastery.',
    creatorId: 33920552,
    creatorName: 'Nosniy Games',
    creatorType: 'Group',
    creatorGroupName: 'Nosniy Games',
    genre: 'Shooter',
    ccu: 148200,
    visits: 2_890_000_000,
    favorites: 3_420_000,
    likes: 1_980_000,
    dislikes: 145_000,
    maxPlayers: 12,
    createdDaysAgo: 380,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 60,
    syncedMinutesAgo: 3,
    trajectory: 'steady_up',
  },
  {
    universeId: 5750914919,
    rootPlaceId: 16732694052,
    name: 'Fisch',
    description: 'Dynamic weather angling expedition featuring rare mutations, rod crafting, and archipelago exploration.',
    creatorId: 34884210,
    creatorName: 'Fisching',
    creatorType: 'Group',
    creatorGroupName: 'Fisching',
    genre: 'Simulation',
    ccu: 196500,
    visits: 1_940_000_000,
    favorites: 4_120_000,
    likes: 1_650_000,
    dislikes: 112_000,
    maxPlayers: 16,
    createdDaysAgo: 210,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 45,
    syncedMinutesAgo: 5,
    trajectory: 'surging',
  },
  {
    universeId: 7018190066,
    rootPlaceId: 116495829188952,
    name: 'Dead Rails Alpha',
    description: 'Cooperative frontier train survival through procedurally populated zombie wastelands.',
    creatorId: 11867394,
    creatorName: 'RCM Games',
    creatorType: 'Group',
    creatorGroupName: 'RCM Games',
    genre: 'Survival',
    ccu: 84200,
    visits: 185_000_000,
    favorites: 920_000,
    likes: 520_000,
    dislikes: 28_000,
    maxPlayers: 10,
    createdDaysAgo: 140,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 20,
    syncedMinutesAgo: 4,
    trajectory: 'breakout',
  },
  {
    universeId: 6412098311,
    rootPlaceId: 19220488112,
    name: 'Clockwork Foundry Tycoon',
    description: 'Build automated brass assembly lines, optimize gear ratios, and power airship logistics.',
    creatorId: 44120912,
    creatorName: 'Cogline Collective',
    creatorType: 'Group',
    creatorGroupName: 'Cogline Collective',
    genre: 'Simulation',
    ccu: 11400,
    visits: 8_400_000,
    favorites: 245_000,
    likes: 118_000,
    dislikes: 6_200,
    maxPlayers: 8,
    createdDaysAgo: 62,
    updatedDaysAgo: 2,
    discoveredDaysAgo: 5,
    syncedMinutesAgo: 8,
    trajectory: 'breakout',
  },
  {
    universeId: 6428910045,
    rootPlaceId: 19388400123,
    name: 'Subzero Salvage Co.',
    description: '4-player co-op arctic diving horror. Recover black-box relics before oxygen or hull integrity fails.',
    creatorId: 44981203,
    creatorName: 'DeepShelf Labs',
    creatorType: 'Group',
    creatorGroupName: 'DeepShelf Labs',
    genre: 'Horror',
    ccu: 7850,
    visits: 4_120_000,
    favorites: 192_000,
    likes: 88_400,
    dislikes: 4_100,
    maxPlayers: 6,
    createdDaysAgo: 48,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 4,
    syncedMinutesAgo: 7,
    trajectory: 'surging',
  },
  {
    universeId: 6450112290,
    rootPlaceId: 19550112290,
    name: 'Parcel Dash: Rooftop Express',
    description: 'Momentum parkour courier game with grapple chains, wall runs, and global route leaderboards.',
    creatorId: 45129044,
    creatorName: 'Kestrel Interactive',
    creatorType: 'Group',
    creatorGroupName: 'Kestrel Interactive',
    genre: 'Obby & Platformer',
    ccu: 2150,
    visits: 1_950_000,
    favorites: 96_000,
    likes: 42_100,
    dislikes: 1_900,
    maxPlayers: 20,
    createdDaysAgo: 40,
    updatedDaysAgo: 2,
    discoveredDaysAgo: 3,
    syncedMinutesAgo: 9,
    trajectory: 'steady_up',
  },
  {
    universeId: 5890123341,
    rootPlaceId: 17110992341,
    name: 'Aegis Bastion TD',
    description: 'Tactical sci-fi tower defense with terrain elevation modifiers and modular turret synergies.',
    creatorId: 39201188,
    creatorName: 'HexGrid Studio',
    creatorType: 'Group',
    creatorGroupName: 'HexGrid Studio',
    genre: 'Strategy',
    ccu: 14600,
    visits: 42_500_000,
    favorites: 510_000,
    likes: 215_000,
    dislikes: 14_200,
    maxPlayers: 8,
    createdDaysAgo: 220,
    updatedDaysAgo: 3,
    discoveredDaysAgo: 35,
    syncedMinutesAgo: 11,
    trajectory: 'steady_up',
  },
  {
    universeId: 4992018832,
    rootPlaceId: 14882019932,
    name: 'Verdant Archipelago',
    description: 'Cozy island alchemy and botanical farming sim with dynamic seasonal weather.',
    creatorId: 31029941,
    creatorName: 'Mosslight Works',
    creatorType: 'Group',
    creatorGroupName: 'Mosslight Works',
    genre: 'Simulation',
    ccu: 1620,
    visits: 3_600_000,
    favorites: 148_000,
    likes: 64_500,
    dislikes: 2_800,
    maxPlayers: 12,
    createdDaysAgo: 195,
    updatedDaysAgo: 4,
    discoveredDaysAgo: 28,
    syncedMinutesAgo: 12,
    trajectory: 'steady_up',
  },
  {
    universeId: 3829104421,
    rootPlaceId: 11293847510,
    name: 'Ironclad Arena Legends',
    description: 'Physics-driven medieval sword and shield dueling with stamina parries and tournament brackets.',
    creatorId: 22910384,
    creatorName: 'Vanguard Forge',
    creatorType: 'Group',
    creatorGroupName: 'Vanguard Forge',
    genre: 'Fighting',
    ccu: 4200,
    visits: 168_000_000,
    favorites: 1_240_000,
    likes: 390_000,
    dislikes: 41_000,
    maxPlayers: 16,
    createdDaysAgo: 620,
    updatedDaysAgo: 6,
    discoveredDaysAgo: 60,
    syncedMinutesAgo: 14,
    trajectory: 'recovering',
  },
  {
    universeId: 3102938471,
    rootPlaceId: 9821039481,
    name: 'Neon Drift Circuit',
    description: 'Arcade street drifting with custom suspension tuning, livery editor, and touge time attacks.',
    creatorId: 19823011,
    creatorName: 'ApexTelemetry',
    creatorType: 'User',
    creatorGroupName: null,
    genre: 'Racing',
    ccu: 1850,
    visits: 245_000_000,
    favorites: 1_820_000,
    likes: 412_000,
    dislikes: 58_000,
    maxPlayers: 24,
    createdDaysAgo: 940,
    updatedDaysAgo: 45,
    discoveredDaysAgo: 80,
    syncedMinutesAgo: 18,
    trajectory: 'sleeping',
  },
  {
    universeId: 6478123901,
    rootPlaceId: 19823410022,
    name: 'Echoes of Cindervale',
    description: 'Action dungeon crawler featuring spell-weaving combos and cooperative world bosses.',
    creatorId: 45889102,
    creatorName: 'Ashen Quill',
    creatorType: 'Group',
    creatorGroupName: 'Ashen Quill',
    genre: 'RPG',
    ccu: 6450,
    visits: 6_800_000,
    favorites: 214_000,
    likes: 94_000,
    dislikes: 5_100,
    maxPlayers: 15,
    createdDaysAgo: 74,
    updatedDaysAgo: 2,
    discoveredDaysAgo: 2,
    syncedMinutesAgo: 6,
    trajectory: 'surging',
  },
  {
    universeId: 5129048821,
    rootPlaceId: 15129048821,
    name: 'Metro Rail Dispatch',
    description: 'Realistic commuter train signaling and line management simulator with multiplayer dispatching.',
    creatorId: 33019284,
    creatorName: 'Trackside Labs',
    creatorType: 'Group',
    creatorGroupName: 'Trackside Labs',
    genre: 'Simulation',
    ccu: 940,
    visits: 12_400_000,
    favorites: 184_000,
    likes: 52_000,
    dislikes: 2_300,
    maxPlayers: 30,
    createdDaysAgo: 410,
    updatedDaysAgo: 5,
    discoveredDaysAgo: 42,
    syncedMinutesAgo: 25,
    trajectory: 'steady_up',
  },
  {
    universeId: 4412098765,
    rootPlaceId: 13209876541,
    name: 'Skyward Hangar Tycoon',
    description: 'Design bush planes, haul cargo across mountain airstrips, and expand your aviation hub.',
    creatorId: 28192034,
    creatorName: 'Propeller Works',
    creatorType: 'Group',
    creatorGroupName: 'Propeller Works',
    genre: 'Adventure',
    ccu: 1180,
    visits: 88_500_000,
    favorites: 620_000,
    likes: 182_000,
    dislikes: 21_500,
    maxPlayers: 10,
    createdDaysAgo: 510,
    updatedDaysAgo: 19,
    discoveredDaysAgo: 55,
    syncedMinutesAgo: 40,
    trajectory: 'declining',
  },
  {
    universeId: 6491023488,
    rootPlaceId: 19910234881,
    name: 'Obsidian Rift Miners',
    description: 'Deep-core drill progression with cooperative cave defense and rare ore refining.',
    creatorId: 46102938,
    creatorName: 'CoreBit Studio',
    creatorType: 'Group',
    creatorGroupName: 'CoreBit Studio',
    genre: 'Simulation',
    ccu: 5320,
    visits: 3_150_000,
    favorites: 142_000,
    likes: 61_200,
    dislikes: 2_900,
    maxPlayers: 12,
    createdDaysAgo: 29,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 1,
    syncedMinutesAgo: 5,
    trajectory: 'breakout',
  },
  {
    universeId: 4729103399,
    rootPlaceId: 14192033991,
    name: 'Starlight Conservatory',
    description: 'Multiplayer musical rhythm and instrument ensemble hall with custom MIDI sheet sharing.',
    creatorId: 30192837,
    creatorName: 'HarmonicBench',
    creatorType: 'User',
    creatorGroupName: null,
    genre: 'Social',
    ccu: 680,
    visits: 9_800_000,
    favorites: 215_000,
    likes: 78_400,
    dislikes: 2_100,
    maxPlayers: 40,
    createdDaysAgo: 320,
    updatedDaysAgo: 7,
    discoveredDaysAgo: 30,
    syncedMinutesAgo: 120,
    trajectory: 'gapped',
  },
  {
    universeId: 5401928374,
    rootPlaceId: 16201928374,
    name: 'Courtroom Zero: Debate',
    description: 'Social deduction and structured mock trial arena where players argue evidence and cross-examine.',
    creatorId: 36102944,
    creatorName: 'GavelSoft',
    creatorType: 'Group',
    creatorGroupName: 'GavelSoft',
    genre: 'Roleplay',
    ccu: 3890,
    visits: 21_400_000,
    favorites: 318_000,
    likes: 132_000,
    dislikes: 9_800,
    maxPlayers: 16,
    createdDaysAgo: 260,
    updatedDaysAgo: 4,
    discoveredDaysAgo: 25,
    syncedMinutesAgo: 9,
    trajectory: 'recovering',
  },
  {
    universeId: 5920183746,
    rootPlaceId: 17592018374,
    name: 'Frostline Strikers',
    description: '6v6 arcade ice hockey with manual stick physics, deke mechanics, and club seasons.',
    creatorId: 40192833,
    creatorName: 'RinkLogic',
    creatorType: 'Group',
    creatorGroupName: 'RinkLogic',
    genre: 'Sports',
    ccu: 2940,
    visits: 18_700_000,
    favorites: 265_000,
    likes: 112_000,
    dislikes: 7_400,
    maxPlayers: 14,
    createdDaysAgo: 155,
    updatedDaysAgo: 2,
    discoveredDaysAgo: 18,
    syncedMinutesAgo: 7,
    trajectory: 'steady_up',
  },
  {
    universeId: 6201938475,
    rootPlaceId: 18620193847,
    name: 'Whispering Pines Motel',
    description: 'Episodic psychological mystery horror set in an abandoned highway motel.',
    creatorId: 42193847,
    creatorName: 'Lanternframe',
    creatorType: 'Group',
    creatorGroupName: 'Lanternframe',
    genre: 'Horror',
    ccu: 1920,
    visits: 5_400_000,
    favorites: 164_000,
    likes: 71_000,
    dislikes: 3_600,
    maxPlayers: 5,
    createdDaysAgo: 88,
    updatedDaysAgo: 3,
    discoveredDaysAgo: 12,
    syncedMinutesAgo: 15,
    trajectory: 'surging',
  },
  {
    universeId: 3592019283,
    rootPlaceId: 10592019283,
    name: 'Titan Siege Sandbox',
    description: 'Construct destructible fortifications and test siege engines in physics multiplayer lobbies.',
    creatorId: 21093847,
    creatorName: 'VoxelKinetic',
    creatorType: 'User',
    creatorGroupName: null,
    genre: 'Action',
    ccu: 1120,
    visits: 132_000_000,
    favorites: 890_000,
    likes: 245_000,
    dislikes: 34_000,
    maxPlayers: 16,
    createdDaysAgo: 780,
    updatedDaysAgo: 68,
    discoveredDaysAgo: 75,
    syncedMinutesAgo: 2200,
    trajectory: 'sleeping',
  },
  {
    universeId: 6510293841,
    rootPlaceId: 20102938412,
    name: 'Skyline Crane Builders',
    description: 'Precision tower crane construction challenge with wind physics and cooperative skyscraper contracts.',
    creatorId: 47102938,
    creatorName: 'Truss & Bolt',
    creatorType: 'Group',
    creatorGroupName: 'Truss & Bolt',
    genre: 'Obby & Platformer',
    ccu: 890,
    visits: 720_000,
    favorites: 48_000,
    likes: null,
    dislikes: null,
    maxPlayers: 10,
    createdDaysAgo: 21,
    updatedDaysAgo: 1,
    discoveredDaysAgo: 1,
    syncedMinutesAgo: 10,
    trajectory: 'surging',
  },
];

function deterministicWave(seed: number, step: number): number {
  const x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function generateSnapshotsForSpec(
  spec: SeedSpec,
  gameId: number,
  nowMs: number,
  startSnapId: number
): { snapshots: GameSnapshot[]; nextSnapId: number } {
  const snapshots: GameSnapshot[] = [];
  let snapId = startSnapId;
  const currentCcu = spec.ccu ?? 500;
  const currentVisits = spec.visits ?? 1_000_000;
  const currentFavs = spec.favorites ?? 10_000;
  const currentLikes = spec.likes;
  const currentDislikes = spec.dislikes;

  // Generate 30d, 14d, 7d, daily, plus 48h/24h/6h/1h points
  const offsetsHours = [
    720, 648, 576, 504, 432, 360, 312, 264, 216, 168, 144, 120, 96, 72, 48, 36, 24, 18, 12, 6, 3,
    1, 0,
  ];

  for (let i = 0; i < offsetsHours.length; i++) {
    const h = offsetsHours[i];
    // For 'gapped' trajectory, intentionally simulate a collection gap around 48h..120h ago
    if (spec.trajectory === 'gapped' && (h === 72 || h === 96)) {
      snapshots.push({
        id: snapId++,
        gameId,
        universeId: spec.universeId,
        ccu: null,
        visits: null,
        favorites: null,
        likes: null,
        dislikes: null,
        collectedAt: new Date(nowMs - h * 3600_000).toISOString(),
        collectionStatus: 'unavailable',
      });
      continue;
    }

    const progress = 1 - h / 720; // 0 at 30d ago, 1 at now
    const noise = (deterministicWave(spec.universeId, i) - 0.5) * 0.08;
    let multiplier = 1;

    switch (spec.trajectory) {
      case 'surging':
        multiplier = 0.36 + 0.64 * Math.pow(progress, 1.8) + noise;
        break;
      case 'breakout':
        multiplier = h <= 168 ? 0.42 + 0.58 * (1 - h / 168) + noise : 0.35 + 0.07 * progress + noise;
        break;
      case 'steady_up':
        multiplier = 0.65 + 0.35 * progress + noise * 0.6;
        break;
      case 'recovering':
        multiplier =
          h > 168
            ? 1.55 - 0.85 * ((720 - h) / 552) + noise
            : 0.7 + 0.3 * (1 - h / 168) + noise * 0.5;
        break;
      case 'sleeping':
        multiplier = 3.8 - 2.8 * Math.pow(progress, 0.7) + noise;
        break;
      case 'declining':
        multiplier = 1.45 - 0.45 * progress + noise;
        break;
      case 'gapped':
        multiplier = 0.78 + 0.22 * progress + noise;
        break;
      case 'stable':
      default:
        multiplier = 0.94 + 0.06 * progress + noise * 0.7;
        break;
    }

    const ccuVal = h === 0 ? currentCcu : Math.max(25, Math.round(currentCcu * multiplier));
    const visitsScale = Math.max(0.55, 1 - (h / 720) * (spec.createdDaysAgo < 90 ? 0.42 : 0.08));
    const favScale = Math.max(0.6, 1 - (h / 720) * (spec.createdDaysAgo < 90 ? 0.36 : 0.07));

    snapshots.push({
      id: snapId++,
      gameId,
      universeId: spec.universeId,
      ccu: ccuVal,
      visits: h === 0 ? currentVisits : Math.round(currentVisits * visitsScale),
      favorites: h === 0 ? currentFavs : Math.round(currentFavs * favScale),
      likes: currentLikes !== null ? (h === 0 ? currentLikes : Math.round(currentLikes * favScale)) : null,
      dislikes:
        currentDislikes !== null
          ? h === 0
            ? currentDislikes
            : Math.round(currentDislikes * favScale)
          : null,
      collectedAt: new Date(nowMs - h * 3600_000 - spec.syncedMinutesAgo * 60_000).toISOString(),
      collectionStatus: currentLikes === null ? 'partial' : 'complete',
    });
  }

  return { snapshots, nextSnapId: snapId };
}

const REAL_SEED_ARTWORK: Record<number, { iconUrl: string; thumbnailUrl: string }> = {
  994732206: {
    iconUrl: 'https://tr.rbxcdn.com/180DAY-8c9483d381a2da30608e6b1bce490bef/256/256/Image/Png/noFilter',
    thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-77b3430ced16006f6da18d6a77b95ea0/768/432/Image/Png/noFilter',
  },
  1686885941: {
    iconUrl: 'https://tr.rbxcdn.com/180DAY-8f95c3c38f7f01b4ebf77c907730fbed/256/256/Image/Png/noFilter',
    thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-9efebcb03ceb3393dac197942e3ba5ea/768/432/Image/Png/noFilter',
  },
  6035872082: {
    iconUrl: 'https://tr.rbxcdn.com/180DAY-e97e0e9e86a8d07642f7e416d273bc65/256/256/Image/Png/noFilter',
    thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-d5afde5495056f523329ae96479de426/768/432/Image/Png/noFilter',
  },
  5750914919: {
    iconUrl: 'https://tr.rbxcdn.com/180DAY-f4f46e60ba461aedad5a7a6fbed5e872/256/256/Image/Png/noFilter',
    thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-ee76e7590f8a474ef14a34dda55c4528/768/432/Image/Png/noFilter',
  },
  7018190066: {
    iconUrl: 'https://tr.rbxcdn.com/180DAY-692c33a69a3a4b6a4a372ea763731a66/256/256/Image/Png/noFilter',
    thumbnailUrl: 'https://tr.rbxcdn.com/180DAY-ffa0a3617465f28976b9b18485e0ac50/768/432/Image/Png/noFilter',
  },
};

export function buildSeedBundle(nowMs: number = Date.now()): SeedBundle {
  const games: GameRecord[] = [];
  const snapshots: GameSnapshot[] = [];
  let nextSnapId = 1;
  const catalogByUniverse = new Map(REAL_ROBLOX_CATALOG.map((g) => [g.universeId, g]));
  const verifiedArtPool = REAL_ROBLOX_CATALOG.filter((g) => g.iconUrl && g.thumbnailUrl);

  SEED_SPECS.forEach((spec, idx) => {
    const id = idx + 1;
    const liveMatch = catalogByUniverse.get(spec.universeId);
    const poolFallback = verifiedArtPool[idx % Math.max(1, verifiedArtPool.length)];
    const artwork = REAL_SEED_ARTWORK[spec.universeId] ?? {
      iconUrl:
        liveMatch?.iconUrl ??
        poolFallback?.iconUrl ??
        'https://tr.rbxcdn.com/180DAY-8c9483d381a2da30608e6b1bce490bef/256/256/Image/Png/noFilter',
      thumbnailUrl:
        liveMatch?.thumbnailUrl ??
        poolFallback?.thumbnailUrl ??
        'https://tr.rbxcdn.com/180DAY-77b3430ced16006f6da18d6a77b95ea0/768/432/Image/Png/noFilter',
    };
    games.push({
      id,
      universeId: spec.universeId,
      rootPlaceId: spec.rootPlaceId,
      name: spec.name,
      description: spec.description,
      creatorId: spec.creatorId,
      creatorName: spec.creatorName,
      creatorType: spec.creatorType,
      creatorGroupName: spec.creatorGroupName,
      genre: spec.genre,
      playing: spec.ccu,
      visits: spec.visits,
      favorites: spec.favorites,
      likes: spec.likes,
      dislikes: spec.dislikes,
      maxPlayers: spec.maxPlayers,
      iconUrl: artwork.iconUrl,
      thumbnailUrl: artwork.thumbnailUrl,
      robloxUrl: `https://www.roblox.com/games/${spec.rootPlaceId}`,
      createdAt: new Date(nowMs - spec.createdDaysAgo * 24 * 3600_000).toISOString(),
      updatedAt: new Date(nowMs - spec.updatedDaysAgo * 24 * 3600_000).toISOString(),
      firstDiscoveredAt: new Date(nowMs - spec.discoveredDaysAgo * 24 * 3600_000).toISOString(),
      lastSyncedAt: new Date(nowMs - spec.syncedMinutesAgo * 60_000).toISOString(),
      lastMetadataSyncedAt: new Date(nowMs - spec.syncedMinutesAgo * 60_000).toISOString(),
      trackingStatus: spec.syncedMinutesAgo > 1440 ? 'stale' : 'active',
      dataSource: 'seed_baseline',
    });

    const gen = generateSnapshotsForSpec(spec, id, nowMs, nextSnapId);
    snapshots.push(...gen.snapshots);
    nextSnapId = gen.nextSnapId;
  });

  const savedFilters: Array<{
    name: string;
    description: string;
    filterConfiguration: FilterGroup;
    sortConfiguration: SortRule[];
    visibleColumns: string[];
    timePeriod: string;
  }> = [
    {
      name: 'High CCU, Low Visits',
      description: 'Experiences maintaining > 2,000 CCU with under 50M lifetime visits.',
      filterConfiguration: {
        id: 'fg-hclv',
        type: 'group',
        logic: 'AND',
        children: [
          { id: 'c1', type: 'condition', field: 'playing', operator: 'gte', value: '2000' },
          { id: 'c2', type: 'condition', field: 'visits', operator: 'lt', value: '50000000' },
        ],
      },
      sortConfiguration: [{ field: 'ccuGrowthPct7d', direction: 'desc' }],
      visibleColumns: ['name', 'creatorName', 'playing', 'ccuGrowthPct7d', 'visits', 'likeRatio', 'genre'],
      timePeriod: '7d',
    },
    {
      name: 'Games With 85%+ Like Ratio',
      description: 'Highly rated experiences with strong player sentiment and active concurrency.',
      filterConfiguration: {
        id: 'fg-like85',
        type: 'group',
        logic: 'AND',
        children: [
          { id: 'c1', type: 'condition', field: 'likeRatio', operator: 'gte', value: '85' },
          { id: 'c2', type: 'condition', field: 'playing', operator: 'gte', value: '500' },
        ],
      },
      sortConfiguration: [
        { field: 'likeRatio', direction: 'desc' },
        { field: 'playing', direction: 'desc' },
      ],
      visibleColumns: ['name', 'creatorName', 'playing', 'likeRatio', 'favorites', 'visits', 'genre'],
      timePeriod: '7d',
    },
    {
      name: 'Fast Growing Simulators',
      description: 'Simulation experiences showing positive 7-day CCU growth above 15%.',
      filterConfiguration: {
        id: 'fg-sim',
        type: 'group',
        logic: 'AND',
        children: [
          { id: 'c1', type: 'condition', field: 'genre', operator: 'eq', value: 'Simulation' },
          { id: 'c2', type: 'condition', field: 'ccuGrowthPct7d', operator: 'gte', value: '15' },
        ],
      },
      sortConfiguration: [{ field: 'ccuGrowthPct7d', direction: 'desc' }],
      visibleColumns: ['name', 'creatorName', 'playing', 'ccuGrowthPct24h', 'ccuGrowthPct7d', 'visits'],
      timePeriod: '7d',
    },
    {
      name: 'High Peak CCU, Low Current CCU',
      description: 'Sleeping giants or recovering titles well below historical peak CCU.',
      filterConfiguration: {
        id: 'fg-peak',
        type: 'group',
        logic: 'AND',
        children: [
          { id: 'c1', type: 'condition', field: 'peakCcu', operator: 'gte', value: '3000' },
          { id: 'c2', type: 'condition', field: 'playing', operator: 'lte', value: '5000' },
        ],
      },
      sortConfiguration: [{ field: 'peakCcu', direction: 'desc' }],
      visibleColumns: ['name', 'playing', 'peakCcu', 'ccuGrowthPct7d', 'visits', 'updatedAt'],
      timePeriod: '30d',
    },
  ];

  const collections: Array<{ name: string; description: string; tags: string[]; universeIds: number[] }> = [];
  const watchlistUniverseIds: number[] = [];

  return { games, snapshots, savedFilters, collections, watchlistUniverseIds };
}

export function buildDemoCollectionsFromSeed(bundle: SeedBundle): CollectionRecord[] {
  const byUniverse = new Map(bundle.games.map((g) => [g.universeId, g]));
  const nowIso = new Date().toISOString();
  return bundle.collections.map((col, idx) => ({
    id: idx + 1,
    name: col.name,
    description: col.description,
    tags: col.tags,
    createdAt: nowIso,
    updatedAt: nowIso,
    items: col.universeIds
      .map((u, itemIdx) => {
        const g = byUniverse.get(u);
        if (!g) return null;
        return {
          id: idx * 100 + itemIdx + 1,
          gameId: g.id,
          privateNote: null,
          addedAt: nowIso,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
  }));
}
