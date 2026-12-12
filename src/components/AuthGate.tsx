import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

interface AuthGateProps {
  onOpenLegal?: (doc: 'privacy' | 'terms') => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onOpenLegal }) => {
  const { loginAsScout, error } = useWorkspace();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const cleanUser = username.trim();
    const cleanPass = password.trim();

    if (!cleanUser) {
      setLocalError('Enter your username.');
      return;
    }
    if (!cleanPass) {
      setLocalError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await loginAsScout(cleanUser, cleanPass);
      if (!res.success) {
        setLocalError(res.error || 'Invalid username or password.');
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--mt-bg)] text-[var(--mt-text)] flex flex-col justify-between px-4 py-8">
      {/* Subtle top workspace bar */}
      <header className="w-full max-w-[380px] mx-auto flex items-center justify-between text-[11px] font-mono-tabular text-[var(--mt-muted)]">
        <span>YUZU</span>
        <span>INTERNAL DESK</span>
      </header>

      {/* Focused sign-in desk */}
      <main className="w-full max-w-[380px] mx-auto my-auto py-8">
        <div className="flex items-center gap-3 mb-7">
          <div className="w-9 h-9 rounded-[6px] bg-white border border-[var(--mt-border)] flex items-center justify-center overflow-hidden p-0.5 shrink-0">
            <img
              src="/assets/aistudio/image_54fc0f17.png"
              alt="Yuzu"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <h1 className="font-display font-semibold text-lg leading-tight tracking-tight text-[var(--mt-text)]">
              Yuzu
            </h1>
            <p className="text-xs text-[var(--mt-muted)]">
              Internal Game Market Analytics Desk
            </p>
          </div>
        </div>

        <div className="rounded-[6px] bg-[var(--mt-card)] border border-[var(--mt-border)] p-6">
          <div className="pb-4 mb-5 border-b border-[var(--mt-border)]">
            <h2 className="font-display font-semibold text-sm text-[var(--mt-text)]">
              Internal Team Sign In
            </h2>
            <p className="mt-1 text-xs text-[var(--mt-muted)]">
              Use the scout credentials issued by your Yuzu administrator.
            </p>
          </div>

          {(localError || error) && (
            <div
              role="alert"
              className="mb-4 px-3 py-2 rounded-[4px] border border-[var(--mt-red)]/35 bg-[var(--mt-red)]/10 text-xs text-[var(--mt-red)] flex items-start gap-2"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.75} />
              <span className="leading-snug">{localError || error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="scout-username"
                className="block text-xs font-medium text-[var(--mt-text)] mb-1.5"
              >
                Scout Username
              </label>
              <input
                id="scout-username"
                type="text"
                autoComplete="username"
                autoFocus
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Issued scout username"
                className="w-full h-9 px-3 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-[13px] text-[var(--mt-text)] placeholder:text-[var(--mt-muted)]/60 focus:border-[var(--mt-accent-ink)] transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="scout-password"
                className="block text-xs font-medium text-[var(--mt-text)] mb-1.5"
              >
                Workspace Password
              </label>
              <div className="relative flex items-center">
                <input
                  id="scout-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Issued workspace password"
                  className="w-full h-9 pl-3 pr-9 rounded-[4px] bg-[var(--mt-bg)] border border-[var(--mt-border)] text-[13px] text-[var(--mt-text)] placeholder:text-[var(--mt-muted)]/60 focus:border-[var(--mt-accent-ink)] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 p-1 rounded-[3px] text-[var(--mt-muted)] hover:text-[var(--mt-text)] transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                  ) : (
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-9 mt-1 px-4 rounded-[4px] bg-[var(--mt-accent)] text-[var(--mt-accent-fg)] text-[13px] font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-4 text-[11px] text-[var(--mt-muted)] text-center leading-relaxed">
          Private internal workspace for Yuzu. Independent tool—never enter third-party or gaming account passwords here.
        </p>
      </main>

      {/* Legal footer */}
      <footer className="w-full max-w-[380px] mx-auto pt-4 border-t border-[var(--mt-border)] flex items-center justify-between text-[11px] text-[var(--mt-muted)]">
        <span>Yuzu</span>
        {onOpenLegal && (
          <nav aria-label="Legal" className="flex items-center gap-3">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal('privacy');
              }}
              className="hover:text-[var(--mt-text)] transition-colors"
            >
              Privacy Policy
            </a>
            <span aria-hidden="true">/</span>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onOpenLegal('terms');
              }}
              className="hover:text-[var(--mt-text)] transition-colors"
            >
              Terms &amp; Conditions
            </a>
          </nav>
        )}
      </footer>
    </div>
  );
};
