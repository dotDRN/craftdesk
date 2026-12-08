import { describe, it, expect, beforeEach } from 'vitest';
import { useChatStore } from '../useChatStore';

describe('useChatStore', () => {
  beforeEach(() => {
    useChatStore.getState().clearMessages();
  });

  it('initializes with default empty state', () => {
    const state = useChatStore.getState();
    expect(state.messages).toEqual([]);
    expect(state.isStreaming).toBe(false);
    expect(state.activeResponse).toBe('');
    expect(state.isChatPanelOpen).toBe(true);
    expect(state.activeRightTab).toBe('chat');
    expect(state.error).toBeNull();
  });

  it('adds user and assistant messages with unique ids and timestamps', () => {
    const userMsg = useChatStore.getState().addMessage({
      role: 'user',
      content: 'Brainstorm three plot twists',
    });

    expect(userMsg.id).toBeDefined();
    expect(userMsg.role).toBe('user');
    expect(userMsg.content).toBe('Brainstorm three plot twists');
    expect(typeof userMsg.timestamp).toBe('number');

    const state = useChatStore.getState();
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toEqual(userMsg);
  });

  it('accumulates streaming tokens into activeResponse and marks isStreaming', () => {
    useChatStore.getState().appendStreamToken('Hello');
    expect(useChatStore.getState().activeResponse).toBe('Hello');
    expect(useChatStore.getState().isStreaming).toBe(true);

    useChatStore.getState().appendStreamToken(' world!');
    expect(useChatStore.getState().activeResponse).toBe('Hello world!');
  });

  it('finishes stream by committing activeResponse as assistant message', () => {
    useChatStore.getState().appendStreamToken('First token. ');
    useChatStore.getState().appendStreamToken('Second token.');
    useChatStore.getState().finishStream();

    const state = useChatStore.getState();
    expect(state.isStreaming).toBe(false);
    expect(state.activeResponse).toBe('');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].role).toBe('assistant');
    expect(state.messages[0].content).toBe('First token. Second token.');
  });

  it('handles finishStream gracefully when activeResponse is empty or whitespace', () => {
    useChatStore.getState().appendStreamToken('   ');
    useChatStore.getState().finishStream();

    const state = useChatStore.getState();
    expect(state.isStreaming).toBe(false);
    expect(state.activeResponse).toBe('');
    expect(state.messages).toHaveLength(0);
  });

  it('aborts stream and commits partial accumulated response', () => {
    useChatStore.getState().appendStreamToken('Partial sentence that was int');
    useChatStore.getState().abortStream();

    const state = useChatStore.getState();
    expect(state.isStreaming).toBe(false);
    expect(state.activeResponse).toBe('');
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].content).toBe('Partial sentence that was int');
  });

  it('clears messages, activeResponse, and errors', () => {
    useChatStore.getState().addMessage({ role: 'user', content: 'Test' });
    useChatStore.getState().appendStreamToken('Accumulating');
    useChatStore.getState().setError('Something failed');

    useChatStore.getState().clearMessages();

    const state = useChatStore.getState();
    expect(state.messages).toEqual([]);
    expect(state.activeResponse).toBe('');
    expect(state.error).toBeNull();
    expect(state.isStreaming).toBe(false);
  });

  it('toggles chat panel visibility and sets active right tab', () => {
    expect(useChatStore.getState().isChatPanelOpen).toBe(true);

    useChatStore.getState().toggleChatPanel();
    expect(useChatStore.getState().isChatPanelOpen).toBe(false);

    useChatStore.getState().setChatPanelOpen(true);
    expect(useChatStore.getState().isChatPanelOpen).toBe(true);

    useChatStore.getState().setActiveRightTab('context');
    expect(useChatStore.getState().activeRightTab).toBe('context');

    useChatStore.getState().setActiveRightTab('chat');
    expect(useChatStore.getState().activeRightTab).toBe('chat');
  });

  it('creates, switches, auto-titles, and deletes multiple conversations', () => {
    useChatStore.setState({ conversations: [], activeConversationId: null, messages: [] });

    // Create first conversation and add message (auto-titles from user message)
    const conv1Id = useChatStore.getState().createNewConversation();
    expect(useChatStore.getState().activeConversationId).toBe(conv1Id);

    useChatStore.getState().addMessage({
      role: 'user',
      content: 'Develop a cyberpunk detective protagonist',
    });
    expect(useChatStore.getState().conversations[0].title).toBe(
      'Develop a cyberpunk detective protagonist',
    );
    expect(useChatStore.getState().messages).toHaveLength(1);

    // Create second conversation
    const conv2Id = useChatStore.getState().createNewConversation('Worldbuilding Notes');
    expect(useChatStore.getState().activeConversationId).toBe(conv2Id);
    expect(useChatStore.getState().messages).toHaveLength(0);

    useChatStore.getState().addMessage({
      role: 'user',
      content: 'Describe the neon district architecture',
    });
    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().conversations).toHaveLength(2);

    // Switch back to first conversation
    useChatStore.getState().selectConversation(conv1Id);
    expect(useChatStore.getState().activeConversationId).toBe(conv1Id);
    expect(useChatStore.getState().messages[0].content).toBe(
      'Develop a cyberpunk detective protagonist',
    );

    // Delete first conversation -> automatically selects remaining conversation
    useChatStore.getState().deleteConversation(conv1Id);
    expect(useChatStore.getState().conversations).toHaveLength(1);
    expect(useChatStore.getState().activeConversationId).toBe(conv2Id);
    expect(useChatStore.getState().messages[0].content).toBe(
      'Describe the neon district architecture',
    );
  });

  it('supports chat modes, temporary chat isolation without saving to conversations, and thread attachment promotion', () => {
    useChatStore.setState({
      conversations: [],
      activeConversationId: null,
      messages: [],
      isTemporaryChat: false,
      chatMode: 'auto',
      threadAttachments: [],
    });

    const regularConvId = useChatStore.getState().createNewConversation('Persistent Thread');
    useChatStore.getState().addMessage({ role: 'user', content: 'Regular saved message' });

    useChatStore.getState().setChatMode('research');
    expect(useChatStore.getState().chatMode).toBe('research');

    // Entering temporary chat starts blank in-memory without touching persistent conversations
    useChatStore.getState().toggleTemporaryChat(true);
    expect(useChatStore.getState().isTemporaryChat).toBe(true);
    expect(useChatStore.getState().messages).toHaveLength(0);

    useChatStore.getState().addMessage({ role: 'user', content: 'Off the record secret' });
    useChatStore.getState().appendStreamToken('Secret reply.');
    useChatStore.getState().finishStream();

    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().conversations).toHaveLength(1);
    expect(useChatStore.getState().conversations[0].messages).toHaveLength(1);

    // Exiting temporary chat restores the saved thread cleanly
    useChatStore.getState().toggleTemporaryChat(false);
    expect(useChatStore.getState().isTemporaryChat).toBe(false);
    expect(useChatStore.getState().activeConversationId).toBe(regularConvId);
    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().messages[0].content).toBe('Regular saved message');

    // Thread attachments stay scoped and can be promoted to permanent project pins
    useChatStore.getState().attachThreadFile('notes/draft.md', 'draft.md', 'Temp draft details');
    expect(useChatStore.getState().threadAttachments).toHaveLength(1);
    expect(useChatStore.getState().getCompiledThreadContext()).toContain('Temp draft details');

    useChatStore.getState().promoteThreadFileToPin('notes/draft.md');
    expect(useChatStore.getState().threadAttachments).toHaveLength(0);
  });
});

