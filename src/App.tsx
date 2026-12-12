import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { AuthGate } from './components/AuthGate';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import { OverviewView } from './views/OverviewView';
import { DiscoverView } from './views/DiscoverView';
import { AnalyzeView } from './views/AnalyzeView';
import { HiddenGemsView } from './views/HiddenGemsView';
import { TrendingView } from './views/TrendingView';
import { GameDatabaseView } from './views/GameDatabaseView';
import { GameDetailView } from './views/GameDetailView';
import { CompareView } from './views/CompareView';
import { WatchlistView } from './views/WatchlistView';
import { CollectionsView } from './views/CollectionsView';
import { RecentlyViewedView, SettingsView } from './views/RecentlyViewedAndSettings';
import { ScoutManagementView } from './views/ScoutManagementView';
import { PrivacyPolicyView, TermsAndConditionsView } from './views/LegalViews';

function getLegalRouteFromPath(): 'privacy' | 'terms' | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
  if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
  if (path === '/terms' || path === '/terms-and-conditions') return 'terms';
  return null;
}

const WorkspaceShell: React.FC = () => {
  const {
    authLoading,
    dataLoading,
    user,
    activeSection,
    navigateTo,
    statusBanner,
    error,
    clearStatusBanner,
    clearError,
  } = useWorkspace();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [publicLegalDoc, setPublicLegalDoc] = useState<'privacy' | 'terms' | null>(() =>
    getLegalRouteFromPath()
  );

  useEffect(() => {
    const onPopState = () => {
      const legal = getLegalRouteFromPath();
      setPublicLegalDoc(legal);
      if (legal && user) {
        navigateTo(legal);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, navigateTo]);

  useEffect(() => {
    if (user && publicLegalDoc) {
      navigateTo(publicLegalDoc);
      setPublicLegalDoc(null);
    }
  }, [user, publicLegalDoc, navigateTo]);

  const openPublicLegal = useCallback((doc: 'privacy' | 'terms') => {
    setPublicLegalDoc(doc);
    try {
      window.history.pushState({}, '', doc === 'privacy' ? '/privacy' : '/terms');
      window.scrollTo({ top: 0 });
    } catch {}
  }, []);

  const closePublicLegal = useCallback(() => {
    setPublicLegalDoc(null);
    try {
      window.history.pushState({}, '', '/');
      window.scrollTo({ top: 0 });
    } catch {}
  }, []);

  useEffect(() => {
    if (!statusBanner) return;
    const t = setTimeout(clearStatusBanner, 4000);
    return () => clearTimeout(t);
  }, [statusBanner, clearStatusBanner]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--mt-bg)] text-[var(--mt-muted)] flex items-center justify-center text-sm">
        Initializing Yuzu workspace...
      </div>
    );
  }

  if (!user) {
    if (publicLegalDoc === 'privacy') {
      return (
        <PrivacyPolicyView
          standalone
          onBack={closePublicLegal}
          onSwitchDoc={openPublicLegal}
        />
      );
    }
    if (publicLegalDoc === 'terms') {
      return (
        <TermsAndConditionsView
          standalone
          onBack={closePublicLegal}
          onSwitchDoc={openPublicLegal}
        />
      );
    }
    return <AuthGate onOpenLegal={openPublicLegal} />;
  }

  return (
    <div className="min-h-screen bg-[var(--mt-bg)] text-[var(--mt-text)] flex">
      <SidebarNav
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar onOpenMobileNav={() => setMobileNavOpen(true)} />

        {statusBanner && (
          <div className="mx-4 lg:mx-6 mt-4 px-4 py-2.5 rounded-lg bg-[var(--mt-elevated)] border border-[var(--mt-purple)]/50 text-xs flex items-center justify-between gap-3">
            <span>{statusBanner}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={clearStatusBanner}
              className="text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mx-4 lg:mx-6 mt-4 px-4 py-2.5 rounded-lg bg-[var(--mt-red)]/10 border border-[var(--mt-red)]/40 text-xs text-[var(--mt-red)] flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={clearError}
              className="text-[var(--mt-red)] hover:opacity-80"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-5 max-w-[1440px] w-full mx-auto">
          {dataLoading && activeSection !== 'privacy' && activeSection !== 'terms' ? (
            <div className="space-y-4">
              <div className="h-8 w-64 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)]" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)]"
                  />
                ))}
              </div>
              <div className="h-72 rounded-lg bg-[var(--mt-card)] border border-[var(--mt-border)]" />
            </div>
          ) : (
            <>
              {activeSection === 'overview' && <OverviewView />}
              {activeSection === 'discover' && <DiscoverView />}
              {activeSection === 'analyze' && <AnalyzeView />}
              {activeSection === 'hidden-gems' && <HiddenGemsView />}
              {activeSection === 'trending' && <TrendingView />}
              {activeSection === 'database' && <GameDatabaseView />}
              {activeSection === 'game-detail' && <GameDetailView />}
              {activeSection === 'compare' && <CompareView />}
              {activeSection === 'watchlist' && <WatchlistView />}
              {activeSection === 'collections' && <CollectionsView />}
              {activeSection === 'recently-viewed' && <RecentlyViewedView />}
              {activeSection === 'settings' && <SettingsView />}
              {activeSection === 'scouts' && <ScoutManagementView />}
              {activeSection === 'privacy' && (
                <PrivacyPolicyView onSwitchDoc={(doc) => navigateTo(doc)} />
              )}
              {activeSection === 'terms' && (
                <TermsAndConditionsView onSwitchDoc={(doc) => navigateTo(doc)} />
              )}
            </>
          )}
        </main>

        <footer className="mt-auto border-t border-[var(--mt-border)] px-4 lg:px-6 py-3.5 text-xs text-[var(--mt-muted)] flex flex-wrap items-center justify-between gap-3">
          <span>&copy; {new Date().getFullYear()} Yuzu</span>
          <nav aria-label="Workspace legal links" className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigateTo('privacy')}
              className={`hover:text-[var(--mt-text)] transition-colors ${
                activeSection === 'privacy' ? 'text-[var(--mt-text)] underline underline-offset-4' : ''
              }`}
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => navigateTo('terms')}
              className={`hover:text-[var(--mt-text)] transition-colors ${
                activeSection === 'terms' ? 'text-[var(--mt-text)] underline underline-offset-4' : ''
              }`}
            >
              Terms &amp; Conditions
            </button>
          </nav>
        </footer>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <WorkspaceProvider>
      <WorkspaceShell />
    </WorkspaceProvider>
  );
}
