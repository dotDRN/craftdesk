import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import { formatResetCountdown, useProviderStore } from '../stores/useProviderStore';
import { useUIStore } from '../stores/useUIStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { extractNodeText, type CanonicalNode } from '../features/formats/CanonicalDocument';
import { DocumentStatsModal } from './dialogs/DocumentStatsModal';
import {
  CheckCircle,
  Save,
  AlertCircle,
  Maximize2,
  Minimize2,
  ChevronUp,
} from 'lucide-react';

const extractText = (nodes: CanonicalNode[]): string => {
  return nodes.map(extractNodeText).filter(Boolean).join(' ');
};

const BASE_ZOOM_OPTIONS = [70, 80, 90, 100, 110, 125, 150, 175, 200];

export const StatusBar: React.FC = () => {
  const { openTabs, activeTabPath } = useWorkspaceStore();
  const readingSpeedWpm = useSettingsStore((s) => s.editor.readingSpeedWpm);
  const minZoom = useSettingsStore((s) => s.editor.minZoom);
  const maxZoom = useSettingsStore((s) => s.editor.maxZoom);
  const defaultZoom = useSettingsStore((s) => s.editor.defaultZoom);
  const zoomOptions = useMemo(() => {
    const set = new Set<number>(
      BASE_ZOOM_OPTIONS.filter((z) => z >= minZoom && z <= maxZoom),
    );
    set.add(defaultZoom);
    return Array.from(set).sort((a, b) => a - b);
  }, [minZoom, maxZoom, defaultZoom]);
  const {
    providers,
    hasAnyAvailableModel,
    earliestResetAt,
    resolveSurfaceModel,
  } = useProviderStore();
  const {
    activeDestination,
    setActiveDestination,
    cursorPosition,
    liveStats,
    zoomLevel,
    setZoomLevel,
    isFocusMode,
    toggleFocusMode,
    layoutMode,
    pageCount,
  } = useUIStore();

  const [isZoomMenuOpen, setIsZoomMenuOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const zoomMenuRef = useRef<HTMLDivElement>(null);

  const activeFile = openTabs.find((tab) => tab.path === activeTabPath);
  const surfaceOpt = resolveSurfaceModel(
    activeDestination === 'chat' ? 'chat' : 'interaction_bar',
  );
  const activeProvider = providers.find((p) => p.is_active) || surfaceOpt?.provider;
  const isAiLocked = providers.length > 0 && !hasAnyAvailableModel;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        if (activeFile) {
          e.preventDefault();
          setIsStatsOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile]);

  // Close zoom menu on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) {
        setIsZoomMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsZoomMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const children = activeFile?.canonicalContent?.children;
  const canonicalStats = useMemo(() => {
    if (!children) {
      return { wordCount: 0, charCount: 0 };
    }
    const text = extractText(children);
    const chars = text.length;
    const words = text.trim().length > 0 ? text.trim().split(/\s+/).filter(Boolean).length : 0;
    return { wordCount: words, charCount: chars };
  }, [children]);

  // Use live stats if editor has typed into, else fallback to canonical content stats
  const wordCount = liveStats.wordCount > 0 ? liveStats.wordCount : canonicalStats.wordCount;
  const charCount = liveStats.charCount > 0 ? liveStats.charCount : canonicalStats.charCount;

  // Reading time based on configurable reading speed (default 200 WPM)
  const readingTime = useMemo(() => {
    if (wordCount === 0) return '< 1 min read';
    const wpm = Math.max(1, readingSpeedWpm || 200);
    const mins = Math.max(1, Math.round(wordCount / wpm));
    return `~${mins} min read`;
  }, [wordCount, readingSpeedWpm]);

  const isSaving = activeFile?.isSaving ?? false;
  const saveError = activeFile?.saveError;

  return (
    <footer
      data-testid="status-bar"
      className="h-[26px] bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center justify-between px-3 text-[11px] text-[var(--text-secondary)] shrink-0 select-none relative z-30 transition-colors duration-150"
    >
      {/* Left Section: Document Name, Encoding, and Cursor Position */}
      <div className="flex items-center gap-3 min-w-0">
        <span
          data-testid="status-document-name"
          className="font-medium text-[var(--text-primary)] truncate max-w-[160px]"
          title={activeFile ? activeFile.path : 'No file open'}
        >
          {activeFile ? activeFile.name : 'No file open'}
        </span>

        {activeFile && (
          <>
            <span className="text-[10px] font-mono text-[var(--text-muted)] hidden md:inline">
              UTF-8
            </span>
            <span
              data-testid="status-cursor-position"
              className="text-[11px] font-mono text-[var(--text-secondary)] flex items-center gap-0.5"
            >
              Ln {cursorPosition.line}, Col {cursorPosition.column}
            </span>
          </>
        )}
      </div>

      {/* Center Section: Live Word Count, Character Count, Reading Time */}
      <div
        data-testid="status-reading-stats"
        className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]"
      >
        {activeFile && (
          <button
            type="button"
            data-testid="status-open-stats-btn"
            onClick={() => setIsStatsOpen(true)}
            title="Click for detailed document statistics (Ctrl+Shift+C)"
            className="flex items-center gap-2 hover:text-[var(--text-primary)] px-1.5 py-0.5 rounded hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
          >
            <span data-testid="status-word-count" className="hidden sm:inline">
              {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}
            </span>
            <span className="text-[var(--border-subtle)] hidden sm:inline">•</span>
            <span data-testid="status-char-count" className="hidden md:inline">
              {charCount.toLocaleString()} chars
            </span>
            <span className="text-[var(--border-subtle)] hidden md:inline">•</span>
            <span data-testid="status-reading-time" className="hidden lg:inline text-[var(--text-muted)]">
              {readingTime}
            </span>
            {layoutMode === 'paginated' && (
              <>
                <span className="text-[var(--border-subtle)] hidden sm:inline">•</span>
                <span data-testid="status-page-count" className="hidden sm:inline font-mono text-[10px] text-[var(--accent-text)] bg-[var(--accent-subtle)] px-1.5 py-0.5 rounded">
                  {pageCount} {pageCount === 1 ? 'page' : 'pages'}
                </span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Right Section: Autosave State, AI Model, Focus Mode, Zoom Control */}
      <div className="flex items-center gap-2.5">
        {/* Autosave State Indicator */}
        {activeFile && (
          <div data-testid="status-save-state" className="flex items-center gap-1 font-medium text-[11px]">
            {isSaving ? (
              <span className="flex items-center gap-1 text-[var(--accent-primary)]">
                <Save size={12} className="animate-pulse" />
                <span className="hidden sm:inline">Saving...</span>
              </span>
            ) : saveError ? (
              <span
                className="flex items-center gap-1 text-[var(--status-error)]"
                title={saveError}
              >
                <AlertCircle size={12} />
                <span className="hidden sm:inline">Save Failed</span>
              </span>
            ) : activeFile.isDirty ? (
              <span className="flex items-center gap-1 text-[var(--status-warning)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)]" />
                <span className="hidden sm:inline">Unsaved</span>
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[var(--status-success)]">
                <CheckCircle size={12} />
                <span className="hidden sm:inline">Saved</span>
              </span>
            )}
          </div>
        )}

        {/* Active AI Model Pill */}
        {isAiLocked ? (
          <button
            type="button"
            data-testid="status-model-badge"
            onClick={() => setActiveDestination('settings')}
            className="hidden xl:inline-flex items-center gap-1 bg-amber-500/15 border border-amber-500/40 text-amber-500 px-2 py-0.2 rounded-xs text-[10px] font-medium cursor-pointer"
            title="All AI models reached their limit. Click to open Settings."
          >
            <AlertCircle size={10} />
            <span>
              AI Paused{earliestResetAt ? ` · Resets ${formatResetCountdown(earliestResetAt)}` : ''}
            </span>
          </button>
        ) : activeProvider ? (
          <span
            data-testid="status-model-badge"
            className="hidden xl:inline-block bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] px-1.5 py-0.2 rounded-xs text-[10px] font-mono truncate max-w-[140px]"
            title={`Active AI Provider: ${activeProvider.name} (${surfaceOpt?.model || activeProvider.default_model})`}
          >
            {surfaceOpt?.model || activeProvider.default_model || activeProvider.name}
          </span>
        ) : (
          <span className="hidden xl:inline-flex items-center gap-1 text-[var(--status-error)] text-[10px]">
            <AlertCircle size={10} /> No Model
          </span>
        )}

        {/* Distraction-Free Focus Mode Toggle */}
        <button
          type="button"
          onClick={toggleFocusMode}
          data-testid="toggle-focus-mode-btn"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
            isFocusMode
              ? 'bg-[var(--accent-primary)] text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
          }`}
          title={isFocusMode ? 'Exit Focus Mode (F11 / Esc)' : 'Distraction-Free Focus Mode (F11)'}
          aria-label={isFocusMode ? 'Exit Focus Mode' : 'Enter Focus Mode'}
        >
          {isFocusMode ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          <span className="hidden lg:inline">{isFocusMode ? 'Focus On' : 'Focus'}</span>
        </button>

        {/* Zoom Level Dropdown */}
        <div ref={zoomMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setIsZoomMenuOpen((prev) => !prev)}
            data-testid="status-zoom-dropdown"
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
            title="Zoom Level"
            aria-label="Adjust zoom level"
            aria-expanded={isZoomMenuOpen}
          >
            <span>{zoomLevel}%</span>
            <ChevronUp size={11} className="text-[var(--text-muted)]" />
          </button>

          {isZoomMenuOpen && (
            <div
              role="menu"
              data-testid="zoom-menu-dropdown"
              className="absolute right-0 bottom-full mb-1 w-24 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
            >
              <div className="px-2.5 py-1 text-[10px] uppercase font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                Zoom
              </div>
              {zoomOptions.map((zoom) => (
                <button
                  key={zoom}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setZoomLevel(zoom);
                    setIsZoomMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 cursor-pointer text-xs font-mono transition-colors ${
                    zoomLevel === zoom
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
                  }`}
                >
                  {zoom}%
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {activeFile && (
        <DocumentStatsModal
          isOpen={isStatsOpen}
          fileName={activeFile.name}
          canonicalContent={activeFile.canonicalContent}
          onClose={() => setIsStatsOpen(false)}
        />
      )}
    </footer>
  );
};
