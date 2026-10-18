import { Header } from './components/Header';
import { BrowserNotice } from './components/BrowserNotice';
import { Sidebar } from './components/Sidebar';
import { EditorWorkspace } from './components/EditorWorkspace';
import { SettingsView } from './components/settings/SettingsView';
import { StatusBar } from './components/StatusBar';
import { RightPanel } from './components/RightPanel';
import { useEffect } from 'react';
import { ProposalPanel } from './components/proposal/ProposalPanel';
import { ChatContainer } from './components/chat/ChatContainer';
import { ChatSidebar } from './components/chat/ChatSidebar';
import { useUIStore } from './stores/useUIStore';
import { useProviderStore } from './store/useProviderStore';
import './index.css';

function App() {
  const {
    activeDestination,
    setActiveDestination,
    isFocusMode,
    toggleFocusMode,
    setFocusMode,
  } = useUIStore();
  const fetchProviders = useProviderStore((s) => s.fetchProviders);

  useEffect(() => {
    if (
      useProviderStore.getState().providers.length === 0 &&
      import.meta.env.MODE !== 'test'
    ) {
      fetchProviders();
    }
  }, [fetchProviders]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        toggleFocusMode();
      } else if (e.key === 'Escape' && isFocusMode) {
        if (document.querySelector('[role="menu"]')) return;
        setFocusMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocusMode, toggleFocusMode, setFocusMode]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] font-sans overflow-hidden transition-colors duration-150">
      <BrowserNotice />
      {!isFocusMode && (
        <Header currentView={activeDestination} onViewChange={setActiveDestination} />
      )}

      <main className="flex-1 flex overflow-hidden relative">
        {/* Workspace Destination (kept mounted in DOM to preserve Lexical & Sidebar state) */}
        <div
          data-testid="destination-workspace"
          className={
            activeDestination === 'workspace'
              ? 'flex-1 flex overflow-hidden h-full w-full'
              : 'hidden'
          }
        >
          <Sidebar />
          <EditorWorkspace />
          <RightPanel />
        </div>

        {/* Dedicated AI Chat Destination (kept mounted in DOM to preserve chat state) */}
        <div
          data-testid="destination-chat"
          className={
            activeDestination === 'chat'
              ? 'flex-1 flex overflow-hidden h-full w-full bg-[var(--bg-app)]'
              : 'hidden'
          }
        >
          <ChatSidebar />
          <div className="flex-1 min-w-0 h-full flex flex-col bg-[var(--bg-surface)]">
            <ChatContainer />
          </div>
        </div>

        {/* Settings Destination */}
        {activeDestination === 'settings' && (
          <div
            data-testid="destination-settings"
            className="flex-1 overflow-y-auto bg-[var(--bg-app)]"
          >
            <SettingsView />
          </div>
        )}

        {/* Global Floating Proposal Diff Panel (accessible from both Workspace and AI Chat) */}
        <ProposalPanel />
      </main>

      <StatusBar />
    </div>
  );
}

export default App;
