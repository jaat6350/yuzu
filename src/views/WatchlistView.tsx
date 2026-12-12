import React, { useMemo, useState } from 'react';
import { Bell, Bookmark, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  formatAlertRuleInWords,
  formatCompactNumber,
  formatPercent,
  getAlertRuleStatusDisplay,
} from '../lib/analytics';
import { GameArtwork } from '../components/GameArtwork';
import type { AlertType } from '../types/mt';

export const WatchlistView: React.FC = () => {
  const {
    games,
    watchlist,
    alerts,
    navigateTo,
    toggleWatchlist,
    addAlert,
    toggleAlert,
    removeAlert,
  } = useWorkspace();

  const [alertGameId, setAlertGameId] = useState<number>(games[0]?.id ?? 0);
  const [alertType, setAlertType] = useState<AlertType>('ccu_above');
  const [threshold, setThreshold] = useState('10000');

  const selectedAlertGameId = games.some((g) => g.id === alertGameId)
    ? alertGameId
    : (games[0]?.id ?? 0);

  const watchedItems = useMemo(
    () =>
      watchlist
        .map((w) => ({
          entry: w,
          game: games.find((g) => g.id === w.gameId),
        }))
        .filter((x): x is { entry: typeof x.entry; game: NonNullable<typeof x.game> } =>
          Boolean(x.game)
        ),
    [watchlist, games]
  );

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(threshold);
    if (!Number.isFinite(num) || !selectedAlertGameId) return;
    await addAlert(selectedAlertGameId, alertType, num);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
          Watchlist &amp; Alerts
        </h1>
        <p className="mt-1 text-sm text-[var(--mt-muted)]">
          Monitor priority experiences, snapshot changes, and CCU or growth threshold rules.
        </p>
      </div>

      {/* Watchlist Table */}
      <div className="rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
            <tr>
              <th className="py-2.5 px-4 font-medium">Experience</th>
              <th className="py-2.5 px-3 font-medium text-right">Current CCU</th>
              <th className="py-2.5 px-3 font-medium text-right">24h CCU Δ</th>
              <th className="py-2.5 px-3 font-medium text-right">Visits</th>
              <th className="py-2.5 px-3 font-medium text-right">Favorites</th>
              <th className="py-2.5 px-3 font-medium text-right">Latest Snapshot</th>
              <th className="py-2.5 px-3 font-medium text-right">Added</th>
              <th className="py-2.5 px-4 font-medium text-right">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--mt-border)]">
            {watchedItems.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--mt-muted)]">
                  Your watchlist is empty. Bookmark any game from Discover, Analyze, or Hidden Gems.
                </td>
              </tr>
            ) : (
              watchedItems.map(({ entry, game }) => (
                <tr key={entry.id} className="hover:bg-[var(--mt-elevated)]/60">
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      onClick={() => navigateTo('game-detail', game.universeId)}
                      className="flex items-center gap-2.5 text-left hover:text-[var(--mt-accent-ink)]"
                    >
                      <GameArtwork
                        name={game.name}
                        genre={game.genre}
                        universeId={game.universeId}
                        iconUrl={game.iconUrl}
                        thumbnailUrl={game.thumbnailUrl}
                        className="w-7 h-7 rounded-md shrink-0"
                      />
                      <div>
                        <div className="font-medium text-[var(--mt-text)]">{game.name}</div>
                        <div className="text-[11px] text-[var(--mt-muted)]">{game.genre}</div>
                      </div>
                    </button>
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-tabular font-semibold ${
                      game.playing === null ? 'text-[var(--mt-muted)]' : ''
                    }`}
                  >
                    {formatCompactNumber(game.playing)}
                  </td>
                  <td
                    title={
                      game.metrics.ccuChange24h === null
                        ? 'Requires 2+ snapshots spanning 24h'
                        : undefined
                    }
                    className={`py-2.5 px-3 text-right font-mono-tabular ${
                      game.metrics.ccuChange24h === null
                        ? 'text-[var(--mt-muted)] cursor-help'
                        : game.metrics.ccuChange24h >= 0
                        ? 'text-[var(--mt-green)]'
                        : 'text-[var(--mt-red)]'
                    }`}
                  >
                    {game.metrics.ccuChange24h !== null
                      ? `${game.metrics.ccuChange24h >= 0 ? '+' : ''}${formatCompactNumber(
                          game.metrics.ccuChange24h
                        )} (${formatPercent(game.metrics.ccuGrowthPct24h, true)})`
                      : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-tabular ${
                      game.visits === null ? 'text-[var(--mt-muted)]' : ''
                    }`}
                  >
                    {formatCompactNumber(game.visits)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono-tabular ${
                      game.favorites === null ? 'text-[var(--mt-muted)]' : ''
                    }`}
                  >
                    {formatCompactNumber(game.favorites)}
                  </td>
                  <td
                    title={!game.lastSyncedAt ? 'No live sync recorded yet' : undefined}
                    className={`py-2.5 px-3 text-right font-mono-tabular text-[var(--mt-muted)] ${!game.lastSyncedAt ? 'cursor-help' : ''}`}
                  >
                    {game.lastSyncedAt
                      ? new Date(game.lastSyncedAt).toLocaleString()
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tabular text-[var(--mt-muted)]">
                    {new Date(entry.addedAt).toLocaleDateString()}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      aria-label={`Remove ${game.name} from watchlist`}
                      onClick={() => toggleWatchlist(game.id)}
                      className="p-1.5 text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Alerts Manager */}
      <div className="p-5 rounded-xl bg-[var(--mt-card)] border border-[var(--mt-border)] space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[var(--mt-accent-ink)]" />
          <h2 className="font-display font-semibold text-base">Alert Rules</h2>
        </div>

        <form onSubmit={handleAddAlert} className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label htmlFor="alert-game" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Experience
            </label>
            <select
              id="alert-game"
              value={selectedAlertGameId}
              onChange={(e) => setAlertGameId(Number(e.target.value))}
              className="h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
            >
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="alert-type" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Trigger Condition
            </label>
            <select
              id="alert-type"
              value={alertType}
              onChange={(e) => setAlertType(e.target.value as AlertType)}
              className="h-9 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)]"
            >
              <option value="ccu_above">CCU Exceeds Threshold</option>
              <option value="ccu_below">CCU Falls Below Threshold</option>
              <option value="ccu_spike">CCU Spike (%)</option>
              <option value="ccu_drop">CCU Drop (%)</option>
              <option value="growth_above">7d Growth Exceeds (%)</option>
              <option value="new_peak">New Recorded Peak CCU</option>
              <option value="favorites_milestone">Favorites Milestone</option>
            </select>
          </div>
          <div>
            <label htmlFor="alert-thresh" className="block text-[11px] text-[var(--mt-muted)] mb-1">
              Threshold
            </label>
            <input
              id="alert-thresh"
              type="number"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="h-9 w-32 px-3 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-border)] font-mono-tabular"
            />
          </div>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] font-medium"
          >
            Create Alert
          </button>
        </form>

        <div className="divide-y divide-[var(--mt-border)] text-xs" data-testid="watchlist-alerts-list">
          {alerts.length === 0 ? (
            <div className="py-6 text-center text-[var(--mt-muted)]">
              No alert rules configured yet. Create a threshold rule above to monitor CCU crossings.
            </div>
          ) : (
            alerts.map((al) => {
              const g = games.find((x) => x.id === al.gameId);
              const status = getAlertRuleStatusDisplay(al, g);
              return (
                <div key={al.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-medium text-[var(--mt-text)]">
                      {g?.name ?? `Game #${al.gameId}`}
                    </span>
                    <span
                      data-testid="watchlist-alert-words"
                      className="text-[var(--mt-muted)]"
                    >
                      {' '}
                      · {formatAlertRuleInWords(al)}
                    </span>
                    <span className="ml-2 text-[11px] text-[var(--mt-muted)]">
                      ({status.label})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleAlert(al.id, !al.enabled)}
                      className={`px-2.5 py-1 rounded border text-[11px] ${
                        al.enabled
                          ? 'border-[var(--mt-green)] text-[var(--mt-green)]'
                          : 'border-[var(--mt-border)] text-[var(--mt-muted)]'
                      }`}
                    >
                      {al.enabled ? 'Enabled' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete alert rule"
                      onClick={() => removeAlert(al.id)}
                      className="p-1 text-[var(--mt-muted)] hover:text-[var(--mt-red)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
