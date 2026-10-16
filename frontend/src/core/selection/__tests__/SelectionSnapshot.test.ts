import { describe, it, expect, beforeEach } from 'vitest';
import { extractSurroundingContext } from '../../../types/selection';
import type { SelectionSnapshot } from '../../../types/selection';
import { useProposalStore } from '../../../stores/useProposalStore';

describe('SelectionSnapshot & Context Slicing', () => {
  beforeEach(() => {
    useProposalStore.getState().reset();
  });

  describe('extractSurroundingContext', () => {
    it('slices preceding and succeeding context within 500 characters', () => {
      const before = 'A'.repeat(600);
      const selected = 'SELECTED TEXT';
      const after = 'B'.repeat(600);
      const fullText = before + selected + after;

      const startIndex = 600;
      const endIndex = 600 + selected.length;

      const { contextBefore, contextAfter } = extractSurroundingContext(
        fullText,
        startIndex,
        endIndex,
        500,
      );

      expect(contextBefore.length).toBe(500);
      expect(contextBefore).toBe('A'.repeat(500));
      expect(contextAfter.length).toBe(500);
      expect(contextAfter).toBe('B'.repeat(500));
    });

    it('handles selection at the very beginning of the document', () => {
      const selected = 'Beginning text';
      const after = ' followed by the rest of the chapter.';
      const fullText = selected + after;

      const { contextBefore, contextAfter } = extractSurroundingContext(
        fullText,
        0,
        selected.length,
        500,
      );

      expect(contextBefore).toBe('');
      expect(contextAfter).toBe(after);
    });

    it('handles selection at the very end of the document', () => {
      const before = 'Start of story ending with ';
      const selected = 'the final words.';
      const fullText = before + selected;

      const { contextBefore, contextAfter } = extractSurroundingContext(
        fullText,
        before.length,
        fullText.length,
        500,
      );

      expect(contextBefore).toBe(before);
      expect(contextAfter).toBe('');
    });

    it('handles empty document or empty selection without throwing', () => {
      const emptyResult = extractSurroundingContext('', 0, 0, 500);
      expect(emptyResult).toEqual({ contextBefore: '', contextAfter: '' });

      const outOfBounds = extractSurroundingContext('Short text', -5, 100, 500);
      expect(outOfBounds.contextBefore).toBe('');
      expect(outOfBounds.contextAfter).toBe('');
    });
  });

  describe('useProposalStore Lifecycle & Immutability', () => {
    it('stores immutable snapshot and opens proposal panel', () => {
      const rawSnapshot: SelectionSnapshot = {
        id: 'test-uuid-1',
        originalText: 'The old manuscript.',
        nodeKeys: ['node-1'],
        startOffset: 10,
        endOffset: 29,
        contextBefore: 'Opening: ',
        contextAfter: ' End.',
        bufferVersion: 3,
        timestamp: 1718000000000,
      };

      const store = useProposalStore.getState();
      store.setSnapshot(rawSnapshot);

      const active = useProposalStore.getState().activeSnapshot;
      expect(active).not.toBeNull();
      expect(active?.originalText).toBe('The old manuscript.');
      expect(active?.bufferVersion).toBe(3);
      expect(useProposalStore.getState().isPanelOpen).toBe(true);

      // Verify immutability check: mutating raw object does not corrupt stored state
      rawSnapshot.originalText = 'MUTATED TEXT';
      rawSnapshot.bufferVersion = 999;

      const activeAfterMutation = useProposalStore.getState().activeSnapshot;
      expect(activeAfterMutation?.originalText).toBe('The old manuscript.');
      expect(activeAfterMutation?.bufferVersion).toBe(3);
    });

    it('manages generation state and token appending', () => {
      const store = useProposalStore.getState();
      store.setGenerating(true);
      expect(useProposalStore.getState().isGenerating).toBe(true);

      store.appendToken('The ');
      store.appendToken('golden ');
      store.appendToken('sunset.');

      expect(useProposalStore.getState().proposedText).toBe('The golden sunset.');

      store.setError('Connection lost');
      expect(useProposalStore.getState().error).toBe('Connection lost');
      expect(useProposalStore.getState().isGenerating).toBe(false);

      store.reset();
      expect(useProposalStore.getState().activeSnapshot).toBeNull();
      expect(useProposalStore.getState().proposedText).toBe('');
      expect(useProposalStore.getState().error).toBeNull();
      expect(useProposalStore.getState().isPanelOpen).toBe(false);
    });
  });
});
