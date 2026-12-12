import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatCompactNumber, formatPercent } from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';
import { QuickActionsMenu } from '../components/QuickActionsMenu';
import type { UserPreferences } from '../types/mt';

export const RecentlyViewedView: React.FC = () => {
  const { games, recentlyViewed, navigateTo } = useWorkspace();

  const items = recentlyViewed
    .map((rv) => ({
      viewedAt: rv.viewedAt,
      game: games.find((g) => g.id === rv.gameId),
    }))
    .filter((x): x is { viewedAt: string; game: NonNullable<typeof x.game> } => Boolean(x.game));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
          Recently Viewed
        </h1>
        <p className="mt-1 text-sm text-[var(--mt-muted)]">
          Automatically recorded history of game research pages you have inspected.
        </p>
      </div>

      <div className="rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] divide-y divide-[var(--mt-border)]">
        {items.length === 0 ? (
          <div className="p-10 text-center text-sm text-[var(--mt-muted)]">
            No game research pages viewed yet. Click any experience to inspect its analytics.
          </div>
        ) : (
          items.map(({ viewedAt, game }) => (
            <div
              key={game.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--mt-elevated)]/50"
            >
              <button
                type="button"
                onClick={() => navigateTo('game-detail', game.universeId)}
                className="flex items-center gap-3 text-left group min-w-0"
              >
                <GameArtwork
                  name={game.name}
                  genre={game.genre}
                  universeId={game.universeId}
                  iconUrl={game.iconUrl}
                  thumbnailUrl={game.thumbnailUrl}
                  className="w-10 h-10 rounded-lg shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-display font-semibold text-sm text-[var(--mt-text)] group-hover:text-[var(--mt-purple)] truncate">
                    {game.name}
                  </div>
                  <div className="text-xs text-[var(--mt-muted)]">
                    {game.creatorName} · {game.genre} · Viewed{' '}
                    {new Date(viewedAt).toLocaleString()}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-4 shrink-0">
                <div className="text-right text-xs font-mono-tabular">
                  <div className="font-semibold">{formatCompactNumber(game.playing)} CCU</div>
                  <div className="text-[var(--mt-muted)]">
                    {formatPercent(game.metrics.ccuGrowthPct7d, true)} 7d
                  </div>
                </div>
                <QuickActionsMenu game={game} compact />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const SettingsView: React.FC = () => {
  const { user, theme, preferences, updateSettings } = useWorkspace();
  const [localTheme, setLocalTheme] = useState<'dark' | 'light'>(theme);
  const [localPrefs, setLocalPrefs] = useState<UserPreferences>(preferences);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings(localTheme, localPrefs);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--mt-muted)]">
          Configure appearance, snapshot collection cadences, and overview dashboard modules.
        </p>
      </div>

      {/* Theme */}
      <div className="p-5 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-3">
        <h2 className="font-display font-semibold text-sm">Appearance</h2>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setLocalTheme('dark');
              void updateSettings('dark', localPrefs);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium transition-colors ${
              localTheme === 'dark'
                ? 'border-[var(--mt-accent-ink)] bg-[var(--mt-accent-soft)] text-[var(--mt-text)]'
                : 'border-[var(--mt-border)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            <span>Dark</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLocalTheme('light');
              void updateSettings('light', localPrefs);
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium transition-colors ${
              localTheme === 'light'
                ? 'border-[var(--mt-accent-ink)] bg-[var(--mt-accent-soft)] text-[var(--mt-text)]'
                : 'border-[var(--mt-border)] text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span>Light</span>
          </button>
        </div>
      </div>

      {/* Snapshot Cadence */}
      <div className="p-5 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-4">
        <div>
          <h2 className="font-display font-semibold text-sm">
            Snapshot Collection Intervals
          </h2>
          <p className="mt-1 text-xs text-[var(--mt-muted)] leading-relaxed">
            Background polling collects CCU snapshots automatically every {localPrefs.ccuIntervalMinutes} minutes across the tracked catalog. Manual &ldquo;Collect Snapshot&rdquo; runs append an immediate out-of-band reading without resetting the background schedule. To prevent duplicate back-to-back points, manual snapshots are blocked within 2 minutes of the previous manual run.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label htmlFor="ccu-int" className="block text-[var(--mt-muted)] mb-1">
              CCU Polling (Minutes)
            </label>
            <input
              id="ccu-int"
              type="number"
              min={5}
              max={60}
              value={localPrefs.ccuIntervalMinutes}
              onChange={(e) =>
                setLocalPrefs((p) => ({ ...p, ccuIntervalMinutes: Number(e.target.value) || 10 }))
              }
              className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] font-mono-tabular"
            />
          </div>
          <div>
            <label htmlFor="visits-int" className="block text-[var(--mt-muted)] mb-1">
              Visits / Votes (Hours)
            </label>
            <input
              id="visits-int"
              type="number"
              min={1}
              max={24}
              value={localPrefs.visitsIntervalHours}
              onChange={(e) =>
                setLocalPrefs((p) => ({ ...p, visitsIntervalHours: Number(e.target.value) || 2 }))
              }
              className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] font-mono-tabular"
            />
          </div>
          <div>
            <label htmlFor="meta-int" className="block text-[var(--mt-muted)] mb-1">
              Metadata Refresh (Hours)
            </label>
            <input
              id="meta-int"
              type="number"
              min={6}
              max={48}
              value={localPrefs.metadataIntervalHours}
              onChange={(e) =>
                setLocalPrefs((p) => ({
                  ...p,
                  metadataIntervalHours: Number(e.target.value) || 12,
                }))
              }
              className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] font-mono-tabular"
            />
          </div>
        </div>
      </div>

      {/* Overview Dashboard Modules — aligned 1:1 with real Overview sections */}
      <div className="p-5 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-3">
        <div>
          <h2 className="font-display font-semibold text-sm">Overview Modules</h2>
          <p className="mt-1 text-xs text-[var(--mt-muted)]">
            Choose which analytical modules appear on your Overview workspace.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {(
            [
              ['activeLeaders', 'Active Leaders & Movers Table'],
              ['ccuTrajectory', 'Indexed CCU Trajectory'],
              ['genreShare', 'Genre CCU Share'],
              ['thresholdAlerts', 'Threshold Alerts (24h)'],
              ['snapshotFeed', 'Recent Snapshot Feed'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2.5 p-2.5 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={localPrefs.overviewWidgets[key] !== false}
                onChange={(e) =>
                  setLocalPrefs((p) => ({
                    ...p,
                    overviewWidgets: {
                      ...p.overviewWidgets,
                      [key]: e.target.checked,
                    },
                  }))
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Dedicated Save Settings bar (separated from Account Session) */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-xs text-[var(--mt-muted)]">
          {savedNotice ? 'Preferences saved.' : 'Changes apply immediately after saving.'}
        </span>
        <button
          type="submit"
          data-testid="save-settings-btn"
          className="px-4 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95 transition-opacity"
        >
          Save Settings
        </button>
      </div>

      {/* Account info (read-only session card) */}
      <div className="p-5 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs">
        <div className="font-medium text-[var(--mt-text)]">Account Session</div>
        <div className="text-[var(--mt-muted)] mt-1 font-mono-tabular">
          {user?.email}
        </div>
      </div>
    </form>
  );
};

