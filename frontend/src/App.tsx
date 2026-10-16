import { useState } from 'react';
import { Header } from './components/Header';
import { BrowserNotice } from './components/BrowserNotice';
import { Toolbar } from './components/Toolbar';
import { Sidebar } from './components/Sidebar';
import { EditorWorkspace } from './components/EditorWorkspace';
import { ProviderSettings } from './components/ProviderSettings';
import { StatusBar } from './components/StatusBar';
import { RightPanel } from './components/RightPanel';
import { ProposalPanel } from './components/proposal/ProposalPanel';
import './index.css';

function App() {
  const [currentView, setCurrentView] = useState<'editor' | 'settings'>('editor');

  return (
    <div className="h-screen w-screen flex flex-col bg-gray-50 text-gray-900 font-sans overflow-hidden">
      <BrowserNotice />
      <Header currentView={currentView} onViewChange={setCurrentView} />
      {currentView === 'editor' && <Toolbar />}

      <main className="flex-1 flex overflow-hidden">
        {currentView === 'editor' ? (
          <>
            <Sidebar />
            <EditorWorkspace />
            <RightPanel />
            <ProposalPanel />
          </>
        ) : (
          <div className="flex-1 overflow-y-auto p-8 bg-gray-50">
            <ProviderSettings />
          </div>
        )}
      </main>

      <StatusBar />
    </div>
  );
}

export default App;
