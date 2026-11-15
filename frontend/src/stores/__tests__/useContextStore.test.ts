import { describe, it, expect, beforeEach } from 'vitest';
import {
  useContextStore,
  estimateTokenCount,
  compileContextFiles,
} from '../useContextStore';

describe('useContextStore & Context Assembly', () => {
  beforeEach(() => {
    useContextStore.getState().clearContext();
  });

  describe('estimateTokenCount', () => {
    it('estimates ~4 characters per token correctly', () => {
      expect(estimateTokenCount('')).toBe(0);
      expect(estimateTokenCount('a')).toBe(1);
      expect(estimateTokenCount('abcd')).toBe(1);
      expect(estimateTokenCount('abcde')).toBe(2);
      expect(estimateTokenCount('12345678')).toBe(2);
      expect(estimateTokenCount('A quick brown fox jumps over the lazy dog.')).toBe(11);
    });
  });

  describe('Attachment lifecycle & deduplication', () => {
    it('attaches a text file and computes tokens', () => {
      const store = useContextStore.getState();
      const text = 'Evelyn Vance, age 28, archivist.';
      store.attachFile('Characters.md', 'Characters.md', text);

      const state = useContextStore.getState();
      expect(state.attachedFiles.length).toBe(1);
      expect(state.attachedFiles[0].name).toBe('Characters.md');
      expect(state.attachedFiles[0].charCount).toBe(text.length);
      expect(state.attachedFiles[0].estimatedTokens).toBe(Math.ceil(text.length / 4));
      expect(state.getTotalTokens()).toBe(Math.ceil(text.length / 4));
      expect(state.isAttached('Characters.md')).toBe(true);
    });

    it('deduplicates when attaching the same path twice, updating content', () => {
      const store = useContextStore.getState();
      store.attachFile('Notes.md', 'Notes.md', 'Initial draft notes.');
      expect(useContextStore.getState().attachedFiles.length).toBe(1);
      expect(useContextStore.getState().attachedFiles[0].content).toBe('Initial draft notes.');

      // Attach same path with updated content
      const updatedText = 'Expanded draft notes with more details.';
      store.attachFile('Notes.md', 'Notes.md', updatedText);
      const state = useContextStore.getState();
      expect(state.attachedFiles.length).toBe(1);
      expect(state.attachedFiles[0].content).toBe(updatedText);
      expect(state.attachedFiles[0].charCount).toBe(updatedText.length);
    });

    it('detaches a file by path', () => {
      const store = useContextStore.getState();
      store.attachFile('File1.md', 'File1.md', 'Content 1');
      store.attachFile('File2.md', 'File2.md', 'Content 2');
      expect(useContextStore.getState().attachedFiles.length).toBe(2);

      store.detachFile('File1.md');
      expect(useContextStore.getState().attachedFiles.length).toBe(1);
      expect(useContextStore.getState().isAttached('File1.md')).toBe(false);
      expect(useContextStore.getState().isAttached('File2.md')).toBe(true);
    });

    it('clears all attached files', () => {
      const store = useContextStore.getState();
      store.attachFile('File1.md', 'File1.md', 'Content 1');
      store.attachFile('File2.md', 'File2.md', 'Content 2');
      expect(useContextStore.getState().attachedFiles.length).toBe(2);

      store.clearContext();
      expect(useContextStore.getState().attachedFiles.length).toBe(0);
      expect(useContextStore.getState().getTotalTokens()).toBe(0);
    });

    it('rejects files exceeding 50,000 words to guard memory consumption', () => {
      const store = useContextStore.getState();
      const largeContent = new Array(50001).fill('word').join(' ');
      store.attachFile('Giant.md', 'Giant.md', largeContent);

      const state = useContextStore.getState();
      expect(state.attachedFiles.length).toBe(0);
      expect(state.error).toContain('50,000 word safety limit');
    });
  });

  describe('Context Compilation Format', () => {
    it('compiles attached files with standard file delimiters', () => {
      const store = useContextStore.getState();
      store.attachFile(
        'Characters.md',
        'Characters.md',
        'Protagonist: Evelyn Vance, 28, archivist.\nAntagonist: Director Morris.',
      );
      store.attachFile(
        'Style_Guide.md',
        'Style_Guide.md',
        'Tone: Atmospheric gothic noir.\nVoice: Third person limited.',
      );

      const compiled = store.getCompiledContext();
      expect(compiled).toBe(
        '=== FILE: Characters.md ===\n' +
          'Protagonist: Evelyn Vance, 28, archivist.\n' +
          'Antagonist: Director Morris.\n\n' +
          '=== FILE: Style_Guide.md ===\n' +
          'Tone: Atmospheric gothic noir.\n' +
          'Voice: Third person limited.',
      );
    });

    it('returns empty string when no files are attached', () => {
      expect(useContextStore.getState().getCompiledContext()).toBe('');
    });

    it('honors maxTokens budget parameter during compilation', () => {
      const files = [
        {
          path: '1.md',
          name: '1.md',
          content: 'Alpha sentence.',
          charCount: 15,
          estimatedTokens: 4,
        },
        {
          path: '2.md',
          name: '2.md',
          content: 'Beta sentence that is substantially longer to test truncation.',
          charCount: 62,
          estimatedTokens: 16,
        },
      ];

      // Very small token budget
      const result = compileContextFiles(files, 10);
      expect(result).toContain('=== FILE: 1.md ===');
      expect(result).not.toContain('Beta sentence that is substantially longer');
    });
  });
});
