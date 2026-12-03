import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  useContextStore,
  estimateTokenCount,
  compileContextFiles,
  isContextSupportedFile,
} from '../useContextStore';
import {
  extractTextFromFileObject,
  extractDocxPlainText,
} from '../../features/formats/extractContextFileText';
import { DocxFormatAdapter } from '../../features/formats/adapters/DocxFormatAdapter';
import { HtmlFormatAdapter } from '../../features/formats/adapters/HtmlFormatAdapter';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';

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

  describe('Binary .docx, .rtf, .html extraction & Pin Hydration', () => {
    it('supports .docx, .md, .txt, .rtf, .html, .fountain and rejects binaries like .png', () => {
      expect(isContextSupportedFile('manuscript.docx')).toBe(true);
      expect(isContextSupportedFile('notes.md')).toBe(true);
      expect(isContextSupportedFile('outline.txt')).toBe(true);
      expect(isContextSupportedFile('draft.rtf')).toBe(true);
      expect(isContextSupportedFile('scene.html')).toBe(true);
      expect(isContextSupportedFile('script.fountain')).toBe(true);
      expect(isContextSupportedFile('cover.png')).toBe(false);
      expect(isContextSupportedFile('app.exe')).toBe(false);
    });

    it('extracts clean prose from a real binary .docx File without binary ZIP garbage', async () => {
      const docxAdapter = new DocxFormatAdapter();
      const docxBytes = await docxAdapter.export({
        type: 'document',
        children: [
          {
            type: 'heading',
            level: 1,
            children: [{ type: 'text', text: 'Obsidian Vault' }],
          },
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: 'Captain Vance hid the silver key inside the clocktower.' },
            ],
          },
        ],
      });

      const blobBytes = new Uint8Array(docxBytes.byteLength);
      blobBytes.set(docxBytes);
      const docxFile = new File([blobBytes.buffer], 'VaultNotes.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

      const extracted = await extractTextFromFileObject(docxFile);
      expect(extracted).toContain('Obsidian Vault');
      expect(extracted).toContain('Captain Vance hid the silver key inside the clocktower.');
      expect(extracted).not.toContain('PK');
    });

    it('extracts clean text from .html and .rtf File objects and rejects empty text', async () => {
      const htmlFile = new File(
        ['<h1>Chapter 3</h1><p>Fog drifted over the harbor.</p>'],
        'chapter3.html',
        { type: 'text/html' },
      );
      const htmlText = await extractTextFromFileObject(htmlFile);
      expect(htmlText).toContain('Chapter 3');
      expect(htmlText).toContain('Fog drifted over the harbor.');
      expect(htmlText).not.toContain('<p>');

      const rtfFile = new File(
        ['{\\rtf1\\ansi{\\fonttbl\\f0 Times;}\\pard Silver lantern in the mist.\\par}'],
        'lantern.rtf',
        { type: 'application/rtf' },
      );
      const rtfText = await extractTextFromFileObject(rtfFile);
      expect(rtfText).toContain('Silver lantern in the mist.');
      expect(rtfText).not.toContain('\\rtf1');

      useContextStore.getState().attachFile('Empty.md', 'Empty.md', '   \n  ');
      expect(useContextStore.getState().attachedFiles).toHaveLength(0);
      expect(useContextStore.getState().error).toContain('contains no readable text');
    });

    it('hydrates persisted SQLite project pins into attachedFiles', async () => {
      vi.spyOn(workspaceIndexSync, 'listPins').mockResolvedValue({
        pins: [
          {
            id: 'pin-1',
            relative_path: 'external://Lore.docx',
            is_external: true,
            external_content: 'The spire runs on starlight.',
          },
          {
            id: 'pin-2',
            relative_path: 'Chapters/Ch1.md',
            is_external: false,
            external_content: '# Chapter 1\nMorning rain.',
          },
        ],
      });

      await useContextStore.getState().hydrateProjectPins('proj-hydrate-1');
      const state = useContextStore.getState();
      expect(state.attachedFiles).toHaveLength(2);
      expect(state.attachedFiles.map((f) => f.name)).toEqual(['Lore.docx', 'Ch1.md']);
      expect(state.getCompiledContext()).toContain('The spire runs on starlight.');
    });

    it('mounts and cleans up DOM-attached <input type="file"> in browser mode and extracts .docx cleanly', async () => {
      const docxAdapter = new DocxFormatAdapter();
      const docxBytes = await docxAdapter.export({
        type: 'document',
        children: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text: 'Fallback picker secret: Indigo Harbor.' }],
          },
        ],
      });
      const rawBuf = new Uint8Array(docxBytes).buffer;
      const directText = await extractDocxPlainText(rawBuf, 'Fallback.docx');
      expect(directText).toContain('Fallback picker secret: Indigo Harbor.');

      const mockFile = new File([rawBuf], 'Fallback.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

      let wasMountedDuringClick = false;
      const originalCreateElement = document.createElement.bind(document);
      const createSpy = vi
        .spyOn(document, 'createElement')
        .mockImplementation((tagName: string) => {
          const el = originalCreateElement(tagName);
          if (tagName.toLowerCase() === 'input') {
            el.click = () => {
              wasMountedDuringClick = document.body.contains(el);
              el.onchange?.({ target: { files: [mockFile] } } as any);
            };
          }
          return el;
        });

      try {
        await useContextStore.getState().importExternalFiles();
        const state = useContextStore.getState();
        expect(wasMountedDuringClick).toBe(true);
        expect(document.querySelector('[data-testid="context-file-input"]')).toBeNull();
        expect(state.error).toBeNull();
        expect(state.attachedFiles).toHaveLength(1);
        expect(state.attachedFiles[0].name).toBe('Fallback.docx');
        expect(state.attachedFiles[0].content).toContain('Fallback picker secret: Indigo Harbor.');
      } finally {
        createSpy.mockRestore();
      }
    });

    it('HtmlFormatAdapter does not exponentially duplicate nested div blocks', async () => {
      const htmlAdapter = new HtmlFormatAdapter();
      const canonical = await htmlAdapter.import(
        '<div><div><p>Alpha</p><p>Beta</p></div></div>',
      );
      expect(canonical.children).toHaveLength(2);
    });
  });
});
