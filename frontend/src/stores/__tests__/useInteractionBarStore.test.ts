import { beforeEach, describe, expect, it } from 'vitest';
import { useInteractionBarStore } from '../useInteractionBarStore';
import { useContextStore } from '../useContextStore';

describe('useInteractionBarStore', () => {
  beforeEach(() => {
    useInteractionBarStore.getState().resetSession(null);
    useContextStore.getState().clearContext();
  });

  it('caps refinement buffer at 3 turns and retains turns on accepted/undid statuses', () => {
    const store = useInteractionBarStore.getState();
    store.resetSession('chapters/ch1.md');

    store.recordTurn({ prompt: 'Turn 1', receipt: 'Receipt 1' });
    store.recordTurn({ prompt: 'Turn 2', receipt: 'Receipt 2' });
    store.attachBeforeSnippetToLatest('Original sentence 2.');
    store.markLatestEditStatus('accepted');

    // Accepting an edit must NOT wipe the turn buffer or beforeSnippet
    let turns = useInteractionBarStore.getState().turns;
    expect(turns).toHaveLength(2);
    expect(turns[1].editStatus).toBe('accepted');
    expect(turns[1].beforeSnippet).toBe('Original sentence 2.');

    const history = useInteractionBarStore.getState().getHistoryMessages();
    expect(history[history.length - 1].content).toContain('[Edit Status: accepted]');
    expect(history[history.length - 1].content).toContain('[Prior Text Snippet: "Original sentence 2."]');

    store.recordTurn({ prompt: 'Turn 3', receipt: 'Receipt 3' });
    store.markLatestEditStatus('undid');
    store.recordTurn({ prompt: 'Turn 4', receipt: 'Receipt 4' });

    turns = useInteractionBarStore.getState().turns;
    expect(turns).toHaveLength(3);
    expect(turns.map((t) => t.prompt)).toEqual(['Turn 2', 'Turn 3', 'Turn 4']);
    expect(turns[1].editStatus).toBe('undid');
  });

  it('supports temporary attachments and promoting them to permanent project pins', () => {
    const store = useInteractionBarStore.getState();
    store.resetSession('chapters/ch1.md');

    store.attachTempFile('notes/villain.md', 'villain.md', 'Baron Thorne hates clockwork.');
    expect(useInteractionBarStore.getState().tempAttachments).toHaveLength(1);
    expect(useInteractionBarStore.getState().getCompiledTempContext()).toContain(
      'Baron Thorne hates clockwork.',
    );

    store.promoteTempFileToPin('notes/villain.md');

    expect(useInteractionBarStore.getState().tempAttachments).toHaveLength(0);
    const pinned = useContextStore.getState().attachedFiles;
    expect(pinned).toHaveLength(1);
    expect(pinned[0].path).toBe('notes/villain.md');
    expect(pinned[0].scope).toBe('permanent');
  });

  it('resets temporary turns, temp attachments, and chat opt-in on document switch or clear', () => {
    const store = useInteractionBarStore.getState();
    store.resetSession('chapters/ch1.md');
    store.recordTurn({ prompt: 'Edit intro', receipt: 'Edited intro' });
    store.attachTempFile('notes/tmp.md', 'tmp.md', 'Temp note.');
    store.setIncludeChatContext(true);

    // Switching active document wipes session state cleanly
    store.resetSession('chapters/ch2.md');

    const state = useInteractionBarStore.getState();
    expect(state.activeDocumentPath).toBe('chapters/ch2.md');
    expect(state.turns).toHaveLength(0);
    expect(state.tempAttachments).toHaveLength(0);
    expect(state.includeChatContext).toBe(false);
    expect(state.lastContextManifest).toBeNull();
  });
});
