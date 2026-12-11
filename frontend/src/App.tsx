import { Suspense, lazy, useEffect } from 'react';
import { Header } from './components/Header';
import { ToastContainer } from './components/ToastContainer';
import { BrowserNotice } from './components/BrowserNotice';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { HomeScreen } from './components/home/HomeScreen';
import { useUIStore } from './stores/useUIStore';
import { useAppBootStore } from './stores/useAppBootStore';
import { useWorkspaceStore } from './stores/useWorkspaceStore';
import { useSettingsStore } from './stores/useSettingsStore';
import './index.css';

const WorkspaceMenuBar = lazy(() =>
  import('./components/WorkspaceMenuBar').then((m) => ({ default: m.WorkspaceMenuBar })),
);
const EditorWorkspace = lazy(() =>
  import('./components/EditorWorkspace').then((m) => ({ default: m.EditorWorkspace })),
);
const SettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const ProposalPanel = lazy(() =>
  import('./components/proposal/ProposalPanel').then((m) => ({ default: m.ProposalPanel })),
);
const ChatContainer = lazy(() =>
  import('./components/chat/ChatContainer').then((m) => ({ default: m.ChatContainer })),
);
const ChatSidebar = lazy(() =>
  import('./components/chat/ChatSidebar').then((m) => ({ default: m.ChatSidebar })),
);
const WorkspaceOverlays = lazy(() =>
  import('./components/WorkspaceOverlays').then((m) => ({ default: m.WorkspaceOverlays })),
);

const ViewLoadingFallback = () => (
  <div className="flex-1 flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
    Loading view...
  </div>
);

function App() {
  const {
    activeDestination,
    setActiveDestination,
    isFocusMode,
    toggleFocusMode,
    setFocusMode,
  } = useUIStore();
  const rootFolder = useWorkspaceStore((s) => s.rootFolder);
  const initializeAppInBackground = useAppBootStore((s) => s.initializeAppInBackground);
  const showMenuBar = useSettingsStore((s) => s.appearance.showMenuBar);
  const showStatusBar = useSettingsStore((s) => s.appearance.showStatusBar);

  useEffect(() => {
    initializeAppInBackground();
  }, [initializeAppInBackground]);

  // Prefetch heavy editor & chat bundles during idle time after Home Screen paints
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    const prefetch = () => {
      import('./components/EditorWorkspace');
      import('./components/chat/ChatContainer');
      import('./components/chat/ChatSidebar');
      import('./components/settings/SettingsView');
      import('./components/proposal/ProposalPanel');
    };
    const win = window as any;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setActiveDestination('settings');
      } else if (e.key === 'F11' && rootFolder) {
        e.preventDefault();
        toggleFocusMode();
      } else if (e.key === 'Escape' && isFocusMode) {
        if (document.querySelector('[role="menu"]')) return;
        setFocusMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocusMode, rootFolder, setActiveDestination, toggleFocusMode, setFocusMode]);

  const effectiveDestination =
    !rootFolder && (activeDestination === 'workspace' || activeDestination === 'chat')
      ? 'home'
      : activeDestination;

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] font-sans overflow-hidden transition-colors duration-150">
      <BrowserNotice />
      {!isFocusMode && (
        <Header currentView={effectiveDestination} onViewChange={setActiveDestination} />
      )}
      {showMenuBar && !isFocusMode && rootFolder && effectiveDestination === 'workspace' && (
        <Suspense fallback={null}>
          <WorkspaceMenuBar />
        </Suspense>
      )}

      <main className="flex-1 flex overflow-hidden relative">
        {/* Home Screen Destination (always starts here on app launch) */}
        {effectiveDestination === 'home' && <HomeScreen />}

        {/* Workspace Destination (mounted once a project folder is opened) */}
        {rootFolder && (
          <div
            data-testid="destination-workspace"
            className={
              effectiveDestination === 'workspace'
                ? 'flex-1 flex overflow-hidden h-full w-full'
                : 'hidden'
            }
          >
            <Sidebar />
            <Suspense fallback={<ViewLoadingFallback />}>
              <EditorWorkspace />
            </Suspense>
          </div>
        )}

        {/* Dedicated AI Chat Destination (mounted once a project folder is opened) */}
        {rootFolder && (
          <div
            data-testid="destination-chat"
            className={
              effectiveDestination === 'chat'
                ? 'flex-1 flex overflow-hidden h-full w-full bg-[var(--bg-app)]'
                : 'hidden'
            }
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              <ChatSidebar />
              <div className="flex-1 min-w-0 h-full flex flex-col bg-[var(--bg-surface)]">
                <ChatContainer />
              </div>
            </Suspense>
          </div>
        )}

        {/* Settings Destination */}
        {effectiveDestination === 'settings' && (
          <div
            data-testid="destination-settings"
            className="flex-1 flex flex-col overflow-hidden bg-[var(--bg-app)]"
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              <SettingsView />
            </Suspense>
          </div>
        )}

        {/* Global Floating Proposal Diff Panel (accessible when a project is open) */}
        {rootFolder && (
          <Suspense fallback={null}>
            <ProposalPanel />
          </Suspense>
        )}
      </main>

      {showStatusBar && effectiveDestination !== 'home' && <StatusBar />}
      {rootFolder && (
        <Suspense fallback={null}>
          <WorkspaceOverlays />
        </Suspense>
      )}
      <ToastContainer />
    </div>
  );
}

export default App;
