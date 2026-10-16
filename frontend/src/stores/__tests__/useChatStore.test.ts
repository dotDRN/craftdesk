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
});
