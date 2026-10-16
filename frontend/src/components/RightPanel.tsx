import React from 'react';
import { MessageSquare, Paperclip, X } from 'lucide-react';
import { ContextManifest } from './context/ContextManifest';
import { ChatContainer } from './chat/ChatContainer';
import { useChatStore } from '../stores/useChatStore';
import { useContextStore } from '../stores/useContextStore';

export const RightPanel: React.FC = () => {
  const { isChatPanelOpen, activeRightTab, setActiveRightTab, setChatPanelOpen } = useChatStore();
  const attachedFiles = useContextStore((s) => s.attachedFiles);

  if (!isChatPanelOpen) {
    return null;
  }

  return (
    <aside
      data-testid="right-panel"
      className="w-80 bg-gray-50 border-l border-gray-200 h-full flex flex-col overflow-hidden shrink-0 select-none"
    >
      {/* Top Tab Bar */}
      <div className="h-10 bg-white border-b border-gray-200 flex items-center justify-between px-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveRightTab('chat')}
            data-testid="right-tab-chat"
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
              activeRightTab === 'chat'
                ? 'bg-purple-100 text-purple-700 font-semibold'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>AI Chat</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveRightTab('context')}
            data-testid="right-tab-context"
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
              activeRightTab === 'context'
                ? 'bg-purple-100 text-purple-700 font-semibold'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
          >
            <Paperclip className="w-3.5 h-3.5" />
            <span>Context</span>
            {attachedFiles.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-3xs font-mono bg-purple-200 text-purple-800">
                {attachedFiles.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setChatPanelOpen(false)}
          data-testid="close-right-panel-btn"
          className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md transition cursor-pointer"
          title="Close sidebar"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-hidden">
        {activeRightTab === 'chat' ? <ChatContainer /> : <ContextManifest />}
      </div>
    </aside>
  );
};
