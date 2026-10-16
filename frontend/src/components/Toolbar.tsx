import React from 'react';
import { MessageSquare, Paperclip, PanelRight } from 'lucide-react';
import { useChatStore } from '../stores/useChatStore';
import { useContextStore } from '../stores/useContextStore';

export const Toolbar: React.FC = () => {
  const { isChatPanelOpen, activeRightTab, toggleChatPanel, setActiveRightTab, setChatPanelOpen } =
    useChatStore();
  const attachedFiles = useContextStore((s) => s.attachedFiles);

  const handleToggleChat = () => {
    if (!isChatPanelOpen) {
      setChatPanelOpen(true);
      setActiveRightTab('chat');
    } else if (activeRightTab !== 'chat') {
      setActiveRightTab('chat');
    } else {
      toggleChatPanel();
    }
  };

  const handleToggleContext = () => {
    if (!isChatPanelOpen) {
      setChatPanelOpen(true);
      setActiveRightTab('context');
    } else if (activeRightTab !== 'context') {
      setActiveRightTab('context');
    } else {
      toggleChatPanel();
    }
  };

  return (
    <div
      data-testid="main-toolbar"
      className="h-10 bg-white border-b border-gray-200 px-4 flex items-center justify-between shrink-0"
    >
      <div className="flex items-center gap-2">
        {/* Left side reserved for future breadcrumb/document actions */}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleToggleChat}
          data-testid="toggle-ai-workspace-btn"
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md font-medium transition cursor-pointer ${
            isChatPanelOpen && activeRightTab === 'chat'
              ? 'bg-purple-100 text-purple-700 border border-purple-200'
              : 'text-gray-600 hover:bg-gray-100 border border-transparent'
          }`}
          title="Toggle AI Chat Workspace"
          aria-label="Toggle AI Workspace"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>AI Chat</span>
        </button>

        <button
          type="button"
          onClick={handleToggleContext}
          data-testid="toggle-ai-context-btn"
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md font-medium transition cursor-pointer ${
            isChatPanelOpen && activeRightTab === 'context'
              ? 'bg-purple-100 text-purple-700 border border-purple-200'
              : 'text-gray-600 hover:bg-gray-100 border border-transparent'
          }`}
          title="Toggle AI Context Manifest"
          aria-label="Toggle Context Manifest"
        >
          <Paperclip className="w-3.5 h-3.5" />
          <span>Context</span>
          {attachedFiles.length > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-3xs font-mono bg-purple-200 text-purple-800">
              {attachedFiles.length}
            </span>
          )}
        </button>

        <div className="h-4 w-px bg-gray-200 mx-1" />

        <button
          type="button"
          onClick={toggleChatPanel}
          data-testid="toggle-right-panel-btn"
          className={`p-1.5 rounded-md transition cursor-pointer ${
            isChatPanelOpen
              ? 'text-purple-600 hover:bg-purple-50'
              : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100'
          }`}
          title={isChatPanelOpen ? 'Collapse right sidebar' : 'Expand right sidebar'}
          aria-label="Toggle Right Panel"
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
