import React, { useMemo } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Compass,
  Database,
  Flame,
  FolderKanban,
  Gem,
  GitCompare,
  History,
  LayoutDashboard,
  Settings,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatExactNumber } from '../lib/analytics';
import type { NavSection } from '../types/mt';

interface SidebarNavProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItemDef {
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}

const MARKET_ITEMS: NavItemDef[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'analyze', label: 'Analyze', icon: SlidersHorizontal },
  { id: 'hidden-gems', label: 'Hidden Gems', icon: Gem },
  { id: 'trending', label: 'Trending', icon: Flame },
  { id: 'database', label: 'Game Database', icon: Database },
];

const WORKSPACE_ITEMS: NavItemDef[] = [
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
  { id: 'collections', label: 'Collections', icon: FolderKanban },
  { id: 'recently-viewed', label: 'Recently Viewed', icon: History },
];

export const SidebarNav: React.FC<SidebarNavProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const {
    activeSection,
    gameDetailSourceSection,
    navigateTo,
    indexProgress,
    watchlist,
    compareGameIds,
    isLeadScout,
    scouts,
  } = useWorkspace();

  const navGroups = useMemo(() => {
    const adminItems: NavItemDef[] = [];
    if (isLeadScout) {
      adminItems.push({ id: 'scouts', label: 'Team & Access', icon: Shield });
    }
    adminItems.push({ id: 'settings', label: 'Settings', icon: Settings });

    return [
      { title: 'MARKET', items: MARKET_ITEMS },
      { title: 'WORKSPACE', items: WORKSPACE_ITEMS },
      { title: 'ADMIN', items: adminItems },
    ];
  }, [isLeadScout]);

  const handleNav = (id: NavSection) => {
    navigateTo(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[var(--mt-sidebar)] border-r border-[var(--mt-border)]">
      {/* Brand header */}
      <div className="h-12 px-3.5 flex items-center justify-between border-b border-[var(--mt-border)] shrink-0">
        {!collapsed ? (
          <button
            type="button"
            onClick={() => handleNav('overview')}
            className="flex items-center gap-2 text-left rounded-[4px]"
          >
            <span className="w-6 h-6 rounded-[5px] bg-white border border-[var(--mt-border)] flex items-center justify-center shrink-0 overflow-hidden p-0.5">
              <img
                src="/assets/aistudio/image_54fc0f17.png"
                alt="Yuzu"
                className="w-full h-full object-contain"
              />
            </span>
            <span className="font-display font-semibold text-sm tracking-tight text-[var(--mt-text)] whitespace-nowrap">
              Yuzu
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleNav('overview')}
            aria-label="Yuzu Overview"
            className="w-7 h-7 mx-auto rounded-[5px] bg-white border border-[var(--mt-border)] flex items-center justify-center overflow-hidden p-0.5"
          >
            <img
              src="/assets/aistudio/image_54fc0f17.png"
              alt="Yuzu"
              className="w-full h-full object-contain"
            />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:flex items-center justify-center w-6 h-6 rounded-[4px] text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)] transition-colors"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          )}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden flex items-center justify-center w-7 h-7 rounded-[4px] text-[var(--mt-muted)] hover:text-[var(--mt-text)]"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Grouped nav links */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
        {navGroups.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <div className="px-2.5 mb-1 text-[10px] font-mono-tabular tracking-wider text-[var(--mt-muted)]/75">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const detailParent =
                  gameDetailSourceSection && gameDetailSourceSection !== 'game-detail'
                    ? gameDetailSourceSection
                    : 'database';
                const isActive =
                  activeSection === item.id ||
                  (activeSection === 'game-detail' && item.id === detailParent);
                const count =
                  item.id === 'database'
                    ? indexProgress.indexedCount
                    : item.id === 'watchlist'
                    ? watchlist.length
                    : item.id === 'compare' && compareGameIds.length > 0
                    ? compareGameIds.length
                    : item.id === 'scouts'
                    ? scouts.length
                    : null;

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-item-${item.id}`}
                    data-active={isActive ? 'true' : 'false'}
                    onClick={() => handleNav(item.id)}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[13px] transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] font-medium before:content-[""] before:absolute before:left-0 before:top-1 before:bottom-1 before:w-[3px] before:rounded-r-[2px] before:bg-[var(--mt-accent-ink)]'
                        : 'text-[var(--mt-muted)] hover:text-[var(--mt-text)] hover:bg-[var(--mt-elevated)]/60 font-normal'
                    } ${collapsed ? 'justify-center px-2' : 'justify-between'}`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon
                        strokeWidth={1.75}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[var(--mt-accent-ink)]' : 'text-[var(--mt-muted)]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && count !== null && count > 0 && (
                      <span className="text-[11px] font-mono-tabular text-[var(--mt-muted)]">
                        {formatExactNumber(count)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Quiet desk footer */}
      {!collapsed && (
        <div className="px-3.5 py-2.5 border-t border-[var(--mt-border)] space-y-1.5 text-[11px] text-[var(--mt-muted)]">
          <div data-testid="sidebar-index-status" className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-mono-tabular uppercase tracking-wider">INDEX</span>
              <span className="font-mono-tabular text-[var(--mt-text)] truncate">
                {indexProgress.label}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 pt-1 text-[11px]">
            <button
              type="button"
              data-testid="nav-item-privacy"
              data-active={activeSection === 'privacy' ? 'true' : 'false'}
              aria-current={activeSection === 'privacy' ? 'page' : undefined}
              onClick={() => handleNav('privacy')}
              className={`relative px-2 py-0.5 rounded-[3px] transition-colors ${
                activeSection === 'privacy'
                  ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] font-medium before:content-[""] before:absolute before:left-0 before:top-0.5 before:bottom-0.5 before:w-[2px] before:bg-[var(--mt-accent-ink)]'
                  : 'hover:text-[var(--mt-text)]'
              }`}
            >
              Privacy
            </button>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              data-testid="nav-item-terms"
              data-active={activeSection === 'terms' ? 'true' : 'false'}
              aria-current={activeSection === 'terms' ? 'page' : undefined}
              onClick={() => handleNav('terms')}
              className={`relative px-2 py-0.5 rounded-[3px] transition-colors ${
                activeSection === 'terms'
                  ? 'bg-[var(--mt-elevated)] text-[var(--mt-text)] font-medium before:content-[""] before:absolute before:left-0 before:top-0.5 before:bottom-0.5 before:w-[2px] before:bg-[var(--mt-accent-ink)]'
                  : 'hover:text-[var(--mt-text)]'
              }`}
            >
              Terms
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-150 ${
          collapsed ? 'w-[56px]' : 'w-[220px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[240px] max-w-[85vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
};
