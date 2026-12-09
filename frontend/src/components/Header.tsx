import React, { useState, useRef, useEffect } from 'react';
import {
  Settings,
  PenTool,
  MessageSquare,
  ChevronRight,
  Sparkles,
  Sun,
  Moon,
  BookOpen,
  Leaf,
  Check,
  Home,
} from 'lucide-react';
import { useUIStore, type AppDestination } from '../stores/useUIStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useProviderStore } from '../store/useProviderStore';
import { useThemeStore, THEMES, type ThemeMode } from '../stores/useThemeStore';
import { useAppBootStore } from '../stores/useAppBootStore';
import { ContextDropdown } from './context/ContextDropdown';

export interface HeaderProps {
  currentView?: AppDestination | 'editor';
  onViewChange?: (view: AppDestination) => void;
}

const THEME_ICONS: Record<ThemeMode, React.ReactNode> = {
  light: <Sun size={14} className="text-amber-500" />,
  dark: <Moon size={14} className="text-sky-400" />,
  sepia: <BookOpen size={14} className="text-amber-700" />,
  sage: <Leaf size={14} className="text-emerald-600" />,
};

export const Header: React.FC<HeaderProps> = ({ currentView, onViewChange }) => {
  const { activeDestination, setActiveDestination, setContextPopoverOpen } = useUIStore();
  const { rootFolder, openTabs, activeTabPath, closeWorkspace } = useWorkspaceStore();
  const {
    providers,
    hasAnyAvailableModel,
    earliestResetAt,
    resolveSurfaceModel,
  } = useProviderStore();
  const { theme, setTheme } = useThemeStore();
  const backendStatus = useAppBootStore((s) => s.backendStatus);

  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const resolvedDestination: AppDestination =
    currentView === 'editor' ? 'workspace' : (currentView ?? activeDestination);

  const hasOpenProject = Boolean(rootFolder);

  const handleSelectDestination = (dest: AppDestination) => {
    setActiveDestination(dest);
    onViewChange?.(dest);
  };

  const handleReturnHome = () => {
    const hasDirty = openTabs.some((t) => t.isDirty);
    if (
      hasDirty &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm('You have unsaved changes in open tabs. Close this project and return to Home?')
    ) {
      return;
    }
    closeWorkspace();
    onViewChange?.('home');
  };

  const activeTab = openTabs.find((t) => t.path === activeTabPath);
  const surfaceOpt = resolveSurfaceModel(
    resolvedDestination === 'chat' ? 'chat' : 'interaction_bar',
  );
  const activeProvider = providers.find((p) => p.is_active) || surfaceOpt?.provider;
  const isAiLocked = providers.length > 0 && !hasAnyAvailableModel;

  return (
    <header
      data-testid="global-header"
      className="h-12 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-between px-4 shrink-0 select-none relative z-40 overflow-visible transition-colors duration-150"
    >
      {/* Left: Branding, Home Switch & Optional Document Breadcrumb */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)] shrink-0">
          <div className="w-7 h-7 rounded-md bg-[var(--accent-primary)] text-white flex items-center justify-center shadow-2xs">
            <PenTool size={15} />
          </div>
          <span className="tracking-tight font-medium hidden sm:inline">Local AI Writing Studio</span>
        </div>

        {hasOpenProject && resolvedDestination !== 'home' && (
          <button
            type="button"
            data-testid="header-home-btn"
            onClick={handleReturnHome}
            className="ml-1 flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)]/70 transition-colors cursor-pointer shrink-0"
            title="Switch Project / Home Screen"
            aria-label="Return to Projects Home"
          >
            <Home size={13} />
            <span className="hidden lg:inline">Projects</span>
          </button>
        )}

        {resolvedDestination === 'workspace' && rootFolder && (
          <div
            data-testid="header-breadcrumb"
            className="hidden md:flex items-center gap-1 text-xs text-[var(--text-secondary)] min-w-0 ml-1 pl-2 border-l border-[var(--border-subtle)] truncate"
          >
            <span className="truncate max-w-[140px]" title={rootFolder.name}>
              {rootFolder.name}
            </span>
            {activeTab && (
              <>
                <ChevronRight size={12} className="text-[var(--text-muted)] shrink-0" />
                <span
                  className="font-medium text-[var(--text-primary)] truncate max-w-[180px]"
                  title={activeTab.path}
                >
                  {activeTab.name}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Center: Segmented Destination Switch (Workspace | AI Chat) when a project is open */}
      {hasOpenProject && resolvedDestination !== 'home' ? (
        <nav
          aria-label="Primary Navigation"
          data-testid="primary-navigation"
          className="flex items-center bg-[var(--bg-canvas)] p-0.5 rounded-lg border border-[var(--border-subtle)] shrink-0"
        >
          <button
            type="button"
            data-testid="nav-workspace-btn"
            onClick={() => handleSelectDestination('workspace')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              resolvedDestination === 'workspace'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <PenTool size={13} />
            <span>Workspace</span>
          </button>

          <button
            type="button"
            data-testid="nav-chat-btn"
            onClick={() => handleSelectDestination('chat')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              resolvedDestination === 'chat'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <MessageSquare size={13} />
            <span>AI Chat</span>
          </button>
        </nav>
      ) : (
        <div className="shrink-0" />
      )}

      {/* Right: Active AI Model / Engine Status, Context Dropdown (when in project), Theme Selector & Settings */}
      <div className="flex items-center justify-end gap-2 flex-1">
        {backendStatus === 'starting' ? (
          <div
            data-testid="header-engine-status"
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)] animate-pulse shrink-0" />
            <span className="font-medium">Starting engine...</span>
          </div>
        ) : (
          activeProvider && (
            <div
              data-testid="header-model-pill"
              className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs ${
                isAiLocked
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-500'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
              title={
                isAiLocked
                  ? `All AI models paused${earliestResetAt ? ` (resets in ${Math.max(1, Math.ceil((earliestResetAt - Date.now() / 1000) / 60))}m)` : ''}`
                  : `Active AI Provider: ${activeProvider.name} (${surfaceOpt?.model || activeProvider.default_model})`
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isAiLocked ? 'bg-amber-500' : 'bg-[var(--status-success)]'
                }`}
              />
              <Sparkles size={11} className="text-[var(--accent-primary)] shrink-0" />
              <span className="truncate max-w-[130px] font-medium">
                {isAiLocked
                  ? 'AI Paused'
                  : surfaceOpt?.model || activeProvider.default_model || activeProvider.name}
              </span>
            </div>
          )
        )}

        {/* Global Context & Story Canon Dropdown (only when a project is open) */}
        {hasOpenProject && resolvedDestination !== 'home' && (
          <ContextDropdown onOpen={() => setIsThemeMenuOpen(false)} />
        )}

        {/* Theme Selector Dropdown */}
        <div ref={themeMenuRef} className="relative z-40">
          <button
            type="button"
            data-testid="header-theme-selector"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setContextPopoverOpen(false);
              setIsThemeMenuOpen((prev) => !prev);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] border border-transparent transition-colors cursor-pointer"
            title={`Current theme: ${THEMES[theme]?.name || 'Theme'}`}
            aria-label="Select color theme"
            aria-expanded={isThemeMenuOpen}
          >
            {THEME_ICONS[theme]}
            <span className="hidden md:inline">{THEMES[theme]?.name}</span>
          </button>

          {isThemeMenuOpen && (
            <div
              role="menu"
              data-testid="theme-menu-dropdown"
              className="absolute right-0 top-full mt-1 w-52 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-2xl py-1 z-50 text-xs"
            >
              <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold border-b border-[var(--border-subtle)]">
                Theme Palette
              </div>
              {(Object.keys(THEMES) as ThemeMode[]).map((themeKey) => {
                const item = THEMES[themeKey];
                const isCurrent = theme === themeKey;
                return (
                  <button
                    key={themeKey}
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setTheme(themeKey);
                      setIsThemeMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer transition-colors ${
                      isCurrent
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {THEME_ICONS[themeKey]}
                      <div>
                        <div className="leading-tight">{item.name}</div>
                        <div className="text-[10px] text-[var(--text-secondary)] font-normal">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    {isCurrent && <Check size={14} className="text-[var(--accent-primary)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Settings Button */}
        <button
          type="button"
          data-testid="nav-settings-btn"
          onClick={() =>
            handleSelectDestination(
              resolvedDestination === 'settings'
                ? hasOpenProject
                  ? 'workspace'
                  : 'home'
                : 'settings',
            )
          }
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            resolvedDestination === 'settings'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-primary)]/30 font-semibold'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] border border-transparent'
          }`}
          title="Settings"
          aria-label="Settings"
        >
          <Settings size={15} />
          <span className="hidden lg:inline">Settings</span>
        </button>
      </div>
    </header>
  );
};
