import { create } from 'zustand';

export interface AttachedContextFile {
  path: string;
  name: string;
  content: string;
  charCount: number;
  estimatedTokens: number; // Math.ceil(charCount / 4)
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function isContextSupportedFile(fileName: string): boolean {
  const ext = fileName.toLowerCase().split('.').pop() || '';
  const textExtensions = ['md', 'markdown', 'txt', 'text', 'fountain', 'rtf'];
  return textExtensions.includes(ext);
}

export function compileContextFiles(
  files: AttachedContextFile[],
  maxTokens?: number,
): string {
  if (files.length === 0) return '';

  const blocks: string[] = [];
  let accumulatedTokens = 0;

  for (const file of files) {
    const header = `=== FILE: ${file.name} ===`;
    const trimmed = file.content.trim();
    const block = `${header}\n${trimmed}`;
    const blockTokens = estimateTokenCount(block);

    if (maxTokens && accumulatedTokens + blockTokens > maxTokens) {
      const remainingTokens = maxTokens - accumulatedTokens;
      const remainingChars = Math.max(0, remainingTokens * 4 - header.length - 2);
      if (remainingChars > 100) {
        const truncatedContent = trimmed.slice(0, remainingChars) + '\n[... truncated]';
        blocks.push(`${header}\n${truncatedContent}`);
      }
      break;
    }

    blocks.push(block);
    accumulatedTokens += blockTokens;
  }

  return blocks.join('\n\n');
}

export interface ContextState {
  attachedFiles: AttachedContextFile[];
  maxTokenLimit: number; // default 8,192
  error: string | null;
  loading: boolean;

  attachFile: (path: string, name: string, content: string) => void;
  detachFile: (path: string) => void;
  clearContext: () => void;
  getCompiledContext: (maxTokens?: number) => string;
  getTotalTokens: () => number;
  isAttached: (path: string) => boolean;
  setError: (error: string | null) => void;
  clearError: () => void;
  setMaxTokenLimit: (limit: number) => void;

  // Import external files via browser file picker
  importExternalFiles: () => Promise<void>;

  // Backwards-compatibility aliases
  externalFiles: AttachedContextFile[];
  importFiles: () => Promise<void>;
  removeFile: (idOrPath: string) => void;
  toggleAttachment: (idOrPath: string) => void;
  getAttachedFiles: () => { name: string; content: string }[];
}

export const useContextStore = create<ContextState>((set, get) => ({
  attachedFiles: [],
  maxTokenLimit: 8192,
  error: null,
  loading: false,

  attachFile: (path: string, name: string, content: string) => {
    // Safety check for large files (> 50,000 words)
    const trimmed = content.trim();
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
    if (wordCount > 50000) {
      set({
        error: `File "${name}" exceeds the 50,000 word safety limit (${wordCount.toLocaleString()} words).`,
      });
      return;
    }

    const charCount = content.length;
    const estimatedTokens = estimateTokenCount(content);

    const newAttachedFile: AttachedContextFile = {
      path,
      name,
      content,
      charCount,
      estimatedTokens,
    };

    set((state) => {
      const existingIdx = state.attachedFiles.findIndex((f) => f.path === path);
      if (existingIdx !== -1) {
        const updated = [...state.attachedFiles];
        updated[existingIdx] = newAttachedFile;
        return {
          attachedFiles: updated,
          externalFiles: updated,
          error: null,
        };
      }
      const updated = [...state.attachedFiles, newAttachedFile];
      return {
        attachedFiles: updated,
        externalFiles: updated,
        error: null,
      };
    });
  },

  detachFile: (path: string) => {
    set((state) => {
      const updated = state.attachedFiles.filter((f) => f.path !== path);
      return {
        attachedFiles: updated,
        externalFiles: updated,
      };
    });
  },

  clearContext: () => {
    set({
      attachedFiles: [],
      externalFiles: [],
      error: null,
    });
  },

  getCompiledContext: (maxTokens?: number) => {
    return compileContextFiles(get().attachedFiles, maxTokens);
  },

  getTotalTokens: () => {
    return get().attachedFiles.reduce((sum, f) => sum + f.estimatedTokens, 0);
  },

  isAttached: (path: string) => {
    return get().attachedFiles.some((f) => f.path === path);
  },

  setError: (error: string | null) => set({ error }),
  clearError: () => set({ error: null }),
  setMaxTokenLimit: (limit: number) => set({ maxTokenLimit: limit }),

  importExternalFiles: async () => {
    set({ loading: true, error: null });
    try {
      if (typeof window !== 'undefined' && 'showOpenFilePicker' in window) {
        const handles = await (window as any).showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'Text and Markdown Files',
              accept: {
                'text/plain': ['.txt'],
                'text/markdown': ['.md', '.markdown'],
              },
            },
          ],
        });

        for (const handle of handles) {
          const file = await handle.getFile();
          if (file.size > 1024 * 1024) {
            set({ error: `File "${file.name}" exceeds the 1MB limit.` });
            continue;
          }
          const text = await file.text();
          if (text.trim().length === 0) {
            set({ error: `File "${file.name}" is empty.` });
            continue;
          }

          get().attachFile(`external://${file.name}`, file.name, text);
        }
        set({ loading: false });
      } else if (typeof document !== 'undefined') {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.accept = '.txt,.md,.markdown';

        input.onchange = async (e: any) => {
          const files = e.target.files;
          if (!files) {
            set({ loading: false });
            return;
          }

          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.size > 1024 * 1024) {
              set({ error: `File "${file.name}" exceeds the 1MB limit.` });
              continue;
            }
            const text = await file.text();
            if (text.trim().length === 0) {
              set({ error: `File "${file.name}" is empty.` });
              continue;
            }
            get().attachFile(`external://${file.name}`, file.name, text);
          }
          set({ loading: false });
        };
        input.click();
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        set({
          error: err?.message || 'Failed to read external files',
          loading: false,
        });
      } else {
        set({ loading: false });
      }
    }
  },

  // Backwards compatibility mappings
  get externalFiles() {
    return get().attachedFiles;
  },
  importFiles: async () => {
    return get().importExternalFiles();
  },
  removeFile: (idOrPath: string) => {
    get().detachFile(idOrPath);
  },
  toggleAttachment: (idOrPath: string) => {
    if (get().isAttached(idOrPath)) {
      get().detachFile(idOrPath);
    }
  },
  getAttachedFiles: () => {
    return get().attachedFiles.map((f) => ({ name: f.name, content: f.content }));
  },
}));
