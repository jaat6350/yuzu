import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Edit2,
  KeyRound,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type { ScoutAccount } from '../types/mt';

const sanitizeMasterText = (text: string, masterUsername?: string): string => {
  if (!text || !masterUsername || !masterUsername.trim()) return text;
  const escaped = masterUsername.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, 'gi'), 'Administrator');
};

export const ScoutManagementView: React.FC = () => {
  const {
    scoutUser,
    isLeadScout,
    scouts,
    scoutActivities,
    scoutLoading,
    fetchScouts,
    createScout,
    updateScout,
    resetScoutPassword,
    deleteScout,
    fetchScoutActivities,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<'roster' | 'activities'>('roster');
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Create member modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [createRole, setCreateRole] = useState<ScoutAccount['role']>('scout');
  const [createNotes, setCreateNotes] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Edit member modal (never exposes or edits plaintext passwords)
  const [editingScout, setEditingScout] = useState<ScoutAccount | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState<ScoutAccount['role']>('scout');
  const [editStatus, setEditStatus] = useState<'active' | 'suspended'>('active');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<ScoutAccount | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [generatedTempPassword, setGeneratedTempPassword] = useState<string | null>(null);
  const [copiedTemp, setCopiedTemp] = useState(false);

  // Activity filter
  const [activityScoutFilter, setActivityScoutFilter] = useState('all');
  const [activityTypeFilter, setActivityTypeFilter] = useState('all');
  const [refreshingActivities, setRefreshingActivities] = useState(false);

  const masterAccount = useMemo(() => scouts.find((s) => s.isMaster), [scouts]);
  const masterUsername = masterAccount?.username || (scoutUser?.isMaster ? scoutUser.username : undefined);

  useEffect(() => {
    if (isLeadScout) {
      void fetchScouts();
      void fetchScoutActivities();
    }
  }, [isLeadScout, fetchScouts, fetchScoutActivities]);

  const handleOpenResetPassword = (scout: ScoutAccount) => {
    setResetTarget(scout);
    setResetNewPassword('');
    setResetError(null);
    setGeneratedTempPassword(null);
    setCopiedTemp(false);
  };

  const handleResetPasswordSubmit = async (mode: 'manual' | 'generate') => {
    if (!resetTarget) return;
    setResetError(null);
    if (mode === 'manual' && resetNewPassword.trim().length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }

    setResetSubmitting(true);
    try {
      const res = await resetScoutPassword(
        resetTarget.id,
        mode === 'manual' ? resetNewPassword.trim() : undefined
      );
      if (!res.success) {
        setResetError(res.error || 'Failed to reset password.');
        return;
      }
      if (res.temporaryPassword) {
        setGeneratedTempPassword(res.temporaryPassword);
      } else {
        setResetTarget(null);
      }
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleOpenCreate = () => {
    setCreateUsername('');
    setCreatePassword('');
    setCreateDisplayName('');
    setCreateRole('scout');
    setCreateNotes('');
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (!createUsername.trim()) {
      setCreateError('Username is required.');
      return;
    }
    if (createUsername.trim().length < 3) {
      setCreateError('Username must be at least 3 characters.');
      return;
    }
    if (!createPassword.trim()) {
      setCreateError('Password is required.');
      return;
    }
    if (createPassword.trim().length < 8) {
      setCreateError('Password must be at least 8 characters.');
      return;
    }

    setCreateSubmitting(true);
    try {
      const res = await createScout({
        username: createUsername.trim(),
        password: createPassword.trim(),
        displayName: createDisplayName.trim() || createUsername.trim(),
        role: createRole,
        notes: createNotes.trim() || undefined,
      });

      if (!res.success) {
        setCreateError(res.error || 'Failed to create account.');
        return;
      }

      setIsCreateOpen(false);
      void fetchScouts();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Error creating account.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleOpenEdit = (scout: ScoutAccount) => {
    setEditingScout(scout);
    setEditUsername(scout.username);
    setEditDisplayName(scout.isMaster ? 'Lead Scout' : scout.displayName);
    setEditRole(scout.role);
    setEditStatus(scout.status);
    setEditNotes(scout.notes || '');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScout) return;
    setEditError(null);

    if (!editUsername.trim()) {
      setEditError('Username cannot be empty.');
      return;
    }

    setEditSubmitting(true);
    try {
      const res = await updateScout(editingScout.id, {
        username: editUsername.trim(),
        displayName: editDisplayName.trim(),
        role: editRole,
        status: editStatus,
        notes: editNotes.trim(),
      });

      if (!res.success) {
        setEditError(res.error || 'Failed to update account.');
        return;
      }

      setEditingScout(null);
      void fetchScouts();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Error updating account.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleConfirmDelete = async (scout: ScoutAccount) => {
    setActionError(null);
    if (scout.isMaster) {
      setActionError('The primary administrator account cannot be deleted.');
      setConfirmDeleteId(null);
      return;
    }

    const res = await deleteScout(scout.id);
    setConfirmDeleteId(null);
    if (!res.success) {
      setActionError(res.error || 'Failed to delete account.');
    }
  };

  const handleRefreshActivities = async () => {
    setRefreshingActivities(true);
    try {
      await fetchScoutActivities({
        username: activityScoutFilter !== 'all' ? activityScoutFilter : undefined,
        actionType: activityTypeFilter !== 'all' ? activityTypeFilter : undefined,
      });
    } finally {
      setRefreshingActivities(false);
    }
  };

  const filteredScouts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scouts.filter((s) => {
      const safeName = s.isMaster ? 'lead scout administrator' : `${s.username} ${s.displayName}`.toLowerCase();
      const matchesSearch =
        !q ||
        safeName.includes(q) ||
        (s.notes && s.notes.toLowerCase().includes(q));
      const matchesRole = roleFilter === 'all' || s.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [scouts, searchTerm, roleFilter]);

  const filteredActivities = useMemo(() => {
    return scoutActivities.filter((a) => {
      const matchesScout =
        activityScoutFilter === 'all' ||
        a.username.toLowerCase() === activityScoutFilter.toLowerCase();
      const matchesType =
        activityTypeFilter === 'all' || a.actionType === activityTypeFilter;
      return matchesScout && matchesType;
    });
  }, [scoutActivities, activityScoutFilter, activityTypeFilter]);

  if (!isLeadScout) {
    return (
      <div className="p-8 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] text-center max-w-md mx-auto mt-12">
        <ShieldAlert className="w-6 h-6 text-[var(--mt-red)] mx-auto mb-3" />
        <h2 className="font-display font-semibold text-base text-[var(--mt-text)]">
          Administrator access required
        </h2>
        <p className="mt-1.5 text-xs text-[var(--mt-muted)] leading-relaxed">
          Team management and audit logs are only available to workspace administrators.
        </p>
      </div>
    );
  }

  const activeScoutsCount = scouts.filter((s) => s.status === 'active').length;
  const suspendedCount = scouts.filter((s) => s.status === 'suspended').length;

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-semibold text-xl tracking-tight text-[var(--mt-text)]">
            Team &amp; Access
          </h1>
          <p className="mt-1 text-sm text-[var(--mt-muted)]">
            Manage member credentials, role permissions, and workspace audit history.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Add member</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-md border border-[var(--mt-red)]/30 bg-[var(--mt-red)]/10 text-xs text-[var(--mt-red)] flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
            className="hover:opacity-80"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact institutional KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--mt-border)] rounded-lg bg-[var(--mt-card)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--mt-border)]">
        <div className="p-4">
          <div className="text-xs text-[var(--mt-muted)]">Total members</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-[var(--mt-text)]">
            {scouts.length}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[var(--mt-muted)]">Active accounts</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-[var(--mt-green)]">
            {activeScoutsCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[var(--mt-muted)]">Suspended</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-[var(--mt-text)]">
            {suspendedCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[var(--mt-muted)]">Audit events</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-[var(--mt-text)]">
            {scoutActivities.length}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-[var(--mt-border)]">
        <button
          type="button"
          onClick={() => setActiveTab('roster')}
          className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'roster'
              ? 'border-[var(--mt-purple)] text-[var(--mt-text)]'
              : 'border-transparent text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
          }`}
        >
          Members ({scouts.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('activities')}
          className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'activities'
              ? 'border-[var(--mt-purple)] text-[var(--mt-text)]'
              : 'border-transparent text-[var(--mt-muted)] hover:text-[var(--mt-text)]'
          }`}
        >
          Activity log ({scoutActivities.length})
        </button>
      </div>

      {/* TAB 1: Members */}
      {activeTab === 'roster' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[var(--mt-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter by name, handle, or note..."
                className="w-full h-9 pl-9 pr-3 rounded-md bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] placeholder:text-[var(--mt-muted)] focus:outline-none focus:border-[var(--mt-purple)]"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter by role"
                className="h-9 px-3 rounded-md bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
              >
                <option value="all">All roles</option>
                <option value="lead_scout">Lead Scout</option>
                <option value="senior_scout">Senior Scout</option>
                <option value="scout">Scout</option>
                <option value="analyst">Analyst</option>
              </select>

              <button
                type="button"
                onClick={() => fetchScouts()}
                aria-label="Refresh member list"
                title="Refresh"
                className="w-9 h-9 rounded-md border border-[var(--mt-border)] bg-[var(--mt-card)] flex items-center justify-center text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scoutLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse" data-testid="team-roster-table">
                <thead className="bg-[var(--mt-sidebar)] border-b border-[var(--mt-border)] text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--mt-muted)]">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Member</th>
                    <th className="py-2.5 px-4 font-medium">Role</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium">Last sign-in</th>
                    <th className="py-2.5 px-4 font-medium">Provisioned by</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--mt-border)]">
                  {filteredScouts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[var(--mt-muted)]">
                        No matching team accounts found.
                      </td>
                    </tr>
                  ) : (
                    filteredScouts.map((scout) => {
                      const isMasterUser = scout.isMaster;
                      const displayLabel = isMasterUser ? 'Lead Scout' : scout.displayName;
                      const handleLabel = isMasterUser ? 'Primary Admin' : `@${scout.username}`;
                      const safeCreator = sanitizeMasterText(scout.createdBy || 'system', masterUsername);

                      return (
                        <tr key={scout.id} className="hover:bg-[var(--mt-elevated)]/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[var(--mt-text)]">{displayLabel}</div>
                            <div className="text-[11px] text-[var(--mt-muted)] font-mono-tabular">
                              {handleLabel}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-[var(--mt-text)] capitalize">
                            {scout.role.replace('_', ' ')}
                          </td>

                          <td className="py-3 px-4">
                            <span
                              className={`text-xs font-medium capitalize ${
                                scout.status === 'active'
                                  ? 'text-[var(--mt-green)]'
                                  : 'text-[var(--mt-red)]'
                              }`}
                            >
                              {scout.status}
                            </span>
                          </td>

                          <td className="py-3 px-4 text-[11px] text-[var(--mt-muted)] font-mono-tabular">
                            {scout.lastLoginAt ? new Date(scout.lastLoginAt).toLocaleString() : '—'}
                          </td>

                          <td className="py-3 px-4 text-[11px] text-[var(--mt-muted)]">
                            {safeCreator}
                          </td>

                          <td className="py-3 px-4 text-right">
                            {confirmDeleteId === scout.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDelete(scout)}
                                  className="px-2 py-1 rounded bg-[var(--mt-red)] text-white text-[11px] font-medium hover:opacity-90"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded border border-[var(--mt-border)] text-[11px] text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  data-testid="reset-password-btn"
                                  onClick={() => handleOpenResetPassword(scout)}
                                  title="Reset password"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--mt-border)] text-[11px] font-medium text-[var(--mt-text)] hover:border-[var(--mt-accent)] hover:bg-[var(--mt-elevated)] transition-colors"
                                >
                                  <KeyRound className="w-3 h-3 text-[var(--mt-muted)]" />
                                  <span>Reset password</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(scout)}
                                  aria-label={`Edit ${displayLabel}`}
                                  title="Edit account"
                                  className="p-1.5 rounded-md text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>

                                {!isMasterUser && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(scout.id)}
                                    aria-label={`Delete ${displayLabel}`}
                                    title="Delete account"
                                    className="p-1.5 rounded-md text-[var(--mt-muted)] hover:text-[var(--mt-red)] hover:bg-[var(--mt-red)]/10 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Activity Log */}
      {activeTab === 'activities' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activityScoutFilter}
                onChange={(e) => setActivityScoutFilter(e.target.value)}
                aria-label="Filter activity by member"
                className="h-9 px-3 rounded-md bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
              >
                <option value="all">All members</option>
                {scouts.map((s) => (
                  <option key={s.id} value={s.username}>
                    {s.isMaster ? 'Lead Scout (Admin)' : `${s.displayName} (@${s.username})`}
                  </option>
                ))}
              </select>

              <select
                value={activityTypeFilter}
                onChange={(e) => setActivityTypeFilter(e.target.value)}
                aria-label="Filter activity by event type"
                className="h-9 px-3 rounded-md bg-[var(--mt-card)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
              >
                <option value="all">All event types</option>
                <option value="login">Sign-ins</option>
                <option value="logout">Sign-outs</option>
                <option value="snapshot_run">Snapshot runs</option>
                <option value="save_filter">Saved queries</option>
                <option value="save_comparison">Saved comparisons</option>
                <option value="save_settings">Settings updates</option>
                <option value="alert_create">Alert created</option>
                <option value="alert_update">Alert updated</option>
                <option value="alert_delete">Alert deleted</option>
                <option value="reset_password">Password resets</option>
                <option value="search">Searches</option>
                <option value="priority_search">Live lookups</option>
                <option value="view_game">Game views</option>
                <option value="watchlist_toggle">Watchlist changes</option>
                <option value="create_collection">Collections</option>
                <option value="save_note">Research notes</option>
                <option value="create_scout">Member added</option>
                <option value="edit_scout">Member updated</option>
                <option value="delete_scout">Member removed</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleRefreshActivities}
              className="px-3 py-1.5 rounded-md border border-[var(--mt-border)] bg-[var(--mt-card)] text-xs font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors flex items-center justify-center gap-1.5 self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingActivities ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          <div className="rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] divide-y divide-[var(--mt-border)] overflow-hidden">
            {filteredActivities.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--mt-muted)]">
                No activity events match the current filters.
              </div>
            ) : (
              filteredActivities.map((act) => {
                const isMasterAct =
                  Boolean(masterUsername) &&
                  act.username.toLowerCase() === masterUsername?.toLowerCase();
                const actorLabel = isMasterAct
                  ? 'Administrator'
                  : sanitizeMasterText(act.username, masterUsername);
                const summaryLabel = sanitizeMasterText(act.actionSummary, masterUsername);

                return (
                  <div
                    key={act.id}
                    className="px-4 py-3 flex items-start justify-between gap-4 hover:bg-[var(--mt-elevated)]/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[var(--mt-muted)]">
                        <span className="font-medium text-[var(--mt-text)]">{actorLabel}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span className="capitalize">{act.actionType.replace('_', ' ')}</span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--mt-text)]">{summaryLabel}</div>
                    </div>

                    <div className="text-[11px] text-[var(--mt-muted)] font-mono-tabular shrink-0">
                      {new Date(act.createdAt).toLocaleString()}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* CREATE MEMBER MODAL */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-md rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--mt-border)]">
              <h3 className="font-display font-semibold text-base text-[var(--mt-text)]">
                Add team member
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setIsCreateOpen(false)}
                className="text-[var(--mt-muted)] hover:text-[var(--mt-text)] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="mt-4 p-3 rounded-md border border-[var(--mt-red)]/30 bg-[var(--mt-red)]/10 text-xs text-[var(--mt-red)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="create-username" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Username
                </label>
                <input
                  id="create-username"
                  type="text"
                  required
                  value={createUsername}
                  onChange={(e) => setCreateUsername(e.target.value)}
                  placeholder="e.g. alex_m"
                  className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                />
              </div>

              <div>
                <label htmlFor="create-password" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Initial password (min. 8 characters)
                </label>
                <input
                  id="create-password"
                  type="password"
                  required
                  minLength={8}
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  placeholder="Hashed server-side on creation"
                  className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)] font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="create-display" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Display name
                </label>
                <input
                  id="create-display"
                  type="text"
                  value={createDisplayName}
                  onChange={(e) => setCreateDisplayName(e.target.value)}
                  placeholder="e.g. Alex Morgan"
                  className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                />
              </div>

              <div>
                <label htmlFor="create-role" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Role
                </label>
                <select
                  id="create-role"
                  value={createRole}
                  onChange={(e) => setCreateRole(e.target.value as ScoutAccount['role'])}
                  className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                >
                  <option value="scout">Scout</option>
                  <option value="senior_scout">Senior Scout</option>
                  <option value="analyst">Market Analyst</option>
                </select>
              </div>

              <div>
                <label htmlFor="create-notes" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Notes
                </label>
                <textarea
                  id="create-notes"
                  rows={2}
                  value={createNotes}
                  onChange={(e) => setCreateNotes(e.target.value)}
                  placeholder="Optional genre focus or team notes"
                  className="w-full p-2.5 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)] resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-3.5 py-2 rounded-md border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="px-4 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95 disabled:opacity-50"
                >
                  {createSubmitting ? 'Creating...' : 'Create account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT MEMBER MODAL */}
      {editingScout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-md rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--mt-border)]">
              <h3 className="font-display font-semibold text-base text-[var(--mt-text)]">
                Edit account
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setEditingScout(null)}
                className="text-[var(--mt-muted)] hover:text-[var(--mt-text)] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="mt-4 p-3 rounded-md border border-[var(--mt-red)]/30 bg-[var(--mt-red)]/10 text-xs text-[var(--mt-red)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="mt-4 space-y-3.5">
              {!editingScout.isMaster && (
                <div>
                  <label htmlFor="edit-username" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                    Username
                  </label>
                  <input
                    id="edit-username"
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                  />
                </div>
              )}

              <div className="p-2.5 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-[11px] text-[var(--mt-muted)]">
                Passwords are stored as salted server-side hashes and cannot be displayed. Use <span className="text-[var(--mt-text)] font-medium">Reset password</span> from the roster to rotate credentials.
              </div>

              <div>
                <label htmlFor="edit-display" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Display name
                </label>
                <input
                  id="edit-display"
                  type="text"
                  required
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                />
              </div>

              {!editingScout.isMaster && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="edit-role" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                      Role
                    </label>
                    <select
                      id="edit-role"
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as ScoutAccount['role'])}
                      className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                    >
                      <option value="scout">Scout</option>
                      <option value="senior_scout">Senior Scout</option>
                      <option value="analyst">Market Analyst</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="edit-status" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                      Status
                    </label>
                    <select
                      id="edit-status"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as 'active' | 'suspended')}
                      className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)]"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="edit-notes" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                  Notes
                </label>
                <textarea
                  id="edit-notes"
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full p-2.5 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-purple)] resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingScout(null)}
                  className="px-3.5 py-2 rounded-md border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="px-4 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95 disabled:opacity-50"
                >
                  {editSubmitting ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-md rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)] p-6">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--mt-border)]">
              <h3 className="font-display font-semibold text-base text-[var(--mt-text)]">
                Reset password
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setResetTarget(null)}
                className="text-[var(--mt-muted)] hover:text-[var(--mt-text)] p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetError && (
              <div className="mt-4 p-3 rounded-md border border-[var(--mt-red)]/30 bg-[var(--mt-red)]/10 text-xs text-[var(--mt-red)] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{resetError}</span>
              </div>
            )}

            {generatedTempPassword ? (
              <div className="mt-4 space-y-4 text-xs">
                <p className="text-[var(--mt-muted)] leading-relaxed">
                  Password reset for{' '}
                  <span className="font-medium text-[var(--mt-text)]">
                    {resetTarget.isMaster ? 'Lead Scout' : resetTarget.displayName}
                  </span>
                  . Active sessions were revoked. Copy this one-time temporary password now; it will not be shown again.
                </p>
                <div className="flex items-center justify-between gap-2 p-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)]">
                  <code className="font-mono-tabular text-sm text-[var(--mt-text)] select-all">
                    {generatedTempPassword}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedTempPassword);
                      setCopiedTemp(true);
                      setTimeout(() => setCopiedTemp(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--mt-border)] text-[11px] font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]"
                  >
                    {copiedTemp ? <Check className="w-3.5 h-3.5 text-[var(--mt-green)]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedTemp ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="px-4 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-xs">
                <p className="text-[var(--mt-muted)] leading-relaxed">
                  Set a new password for{' '}
                  <span className="font-medium text-[var(--mt-text)]">
                    {resetTarget.isMaster ? 'Lead Scout' : resetTarget.displayName}
                  </span>
                  , or generate a one-time temporary password. Existing sessions for this member will be signed out.
                </p>

                <div>
                  <label htmlFor="reset-new-password" className="block text-xs font-medium text-[var(--mt-text)] mb-1">
                    New password (min. 8 characters)
                  </label>
                  <input
                    id="reset-new-password"
                    type="password"
                    minLength={8}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full h-9 px-3 rounded-md bg-[var(--mt-bg)] border border-[var(--mt-border)] text-xs text-[var(--mt-text)] focus:outline-none focus:border-[var(--mt-accent)] font-mono-tabular"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={resetSubmitting}
                    onClick={() => handleResetPasswordSubmit('generate')}
                    className="px-3 py-2 rounded-md border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] disabled:opacity-50"
                  >
                    Generate temporary password
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setResetTarget(null)}
                      className="px-3 py-2 rounded-md border border-[var(--mt-border)] text-xs font-medium text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={resetSubmitting}
                      onClick={() => handleResetPasswordSubmit('manual')}
                      className="px-4 py-2 rounded-md bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-xs font-medium hover:opacity-95 disabled:opacity-50"
                    >
                      {resetSubmitting ? 'Resetting...' : 'Set password'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

