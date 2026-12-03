import { create } from 'zustand';
import { workspaceIndexSync } from '../core/filesystem/WorkspaceIndexSync';
import { isDesktopRuntime } from '../core/filesystem/IFileSystemAdapter';
import { nativeFileSystemAdapter } from '../core/filesystem/NativeFileSystemAdapter';
import {
  extractTextFromFileObject,
  extractTextFromNativePath,
  isContextSupportedFile,
} from '../features/formats/extractContextFileText';

export { isContextSupportedFile };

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

const MAX_EXTERNAL_FILE_BYTES = 10 * 1024 * 1024; // 10MB

function derivePinName(pinPath: string): string {
  const withoutScheme = pinPath.replace(/^external:\/\//, '');
  const parts = withoutScheme.split('/');
  return parts[parts.length - 1] || withoutScheme;
}

export interface ContextState {
  attachedFiles: AttachedContextFile[];
  maxTokenLimit: number; // default 8,192
  error: string | null;
  loading: boolean;

  attachFile: (path: string, name: string, content: string) => void;
  detachFile: (path: string) => void;
  clearContext: () => void;
  hydrateProjectPins: (projectId: string) => Promise<void>;
  getCompiledContext: (maxTokens?: number) => string;
  getTotalTokens: () => number;
  isAttached: (path: string) => boolean;
  setError: (error: string | null) => void;
  clearError: () => void;
  setMaxTokenLimit: (limit: number) => void;

  // Import external files via native/browser file picker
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
    const trimmed = content.trim();
    if (!trimmed) {
      set({
        error: `File "${name}" contains no readable text.`,
      });
      return;
    }

    // Safety check for large files (> 50,000 words)
    const wordCount = trimmed.split(/\s+/).length;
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

    if (import.meta.env.MODE !== 'test') {
      const projectId = workspaceIndexSync.getCurrentProjectId();
      if (projectId) {
        workspaceIndexSync
          .upsertPin(projectId, path, path.startsWith('external://'), content)
          .catch(() => {});
      }
    }
  },

  detachFile: (path: string) => {
    set((state) => {
      const updated = state.attachedFiles.filter((f) => f.path !== path);
      return {
        attachedFiles: updated,
        externalFiles: updated,
      };
    });

    if (import.meta.env.MODE !== 'test') {
      const projectId = workspaceIndexSync.getCurrentProjectId();
      if (projectId) {
        workspaceIndexSync.deletePin(projectId, path).catch(() => {});
      }
    }
  },

  clearContext: () => {
    const prevPaths = get().attachedFiles.map((f) => f.path);
    set({
      attachedFiles: [],
      externalFiles: [],
      error: null,
    });

    if (import.meta.env.MODE !== 'test' && prevPaths.length > 0) {
      const projectId = workspaceIndexSync.getCurrentProjectId();
      if (projectId) {
        for (const p of prevPaths) {
          workspaceIndexSync.deletePin(projectId, p).catch(() => {});
        }
      }
    }
  },

  hydrateProjectPins: async (projectId: string) => {
    if (!projectId) return;
    try {
      const res = await workspaceIndexSync.listPins(projectId);
      const pins = res?.pins || [];
      const dbPinPaths = new Set(pins.map((p) => p.relative_path));

      // Push any already-attached in-memory files that weren't synced yet before project resolution
      if (import.meta.env.MODE !== 'test') {
        for (const f of get().attachedFiles) {
          if (!dbPinPaths.has(f.path)) {
            workspaceIndexSync
              .upsertPin(projectId, f.path, f.path.startsWith('external://'), f.content)
              .catch(() => {});
          }
        }
      }

      if (pins.length === 0) return;

      set((state) => {
        const byPath = new Map<string, AttachedContextFile>(
          state.attachedFiles.map((f) => [f.path, f]),
        );

        for (const pin of pins) {
          if (!pin.external_content || !pin.external_content.trim()) continue;
          const content = pin.external_content;
          const name = derivePinName(pin.relative_path);
          byPath.set(pin.relative_path, {
            path: pin.relative_path,
            name,
            content,
            charCount: content.length,
            estimatedTokens: estimateTokenCount(content),
          });
        }

        const updated = Array.from(byPath.values());
        return {
          attachedFiles: updated,
          externalFiles: updated,
        };
      });
    } catch {
      // Ignore background pin hydration errors
    }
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
    const processSelectedFile = async (file: File) => {
      if (!isContextSupportedFile(file.name)) {
        set({ error: `Unsupported file format: "${file.name}".` });
        return;
      }
      if (file.size > MAX_EXTERNAL_FILE_BYTES) {
        set({ error: `File "${file.name}" exceeds the 10MB limit.` });
        return;
      }
      const text = await extractTextFromFileObject(file);
      if (text.trim().length === 0) {
        set({ error: `File "${file.name}" contains no readable text.` });
        return;
      }
      get().attachFile(`external://${file.name}`, file.name, text);
    };

    const pickViaFileInput = (): Promise<void> =>
      new Promise((resolve) => {
        if (typeof document === 'undefined') {
          set({ loading: false });
          resolve();
          return;
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.accept = '.txt,.md,.markdown,.docx,.rtf,.html,.htm,.fountain';
        input.style.display = 'none';
        input.setAttribute('data-testid', 'context-file-input');
        document.body.appendChild(input);

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          input.remove();
          set({ loading: false });
          resolve();
        };

        input.addEventListener('cancel', finish, { once: true });
        input.onchange = async (e: any) => {
          try {
            const files = e.target?.files;
            if (files) {
              for (let i = 0; i < files.length; i++) {
                await processSelectedFile(files[i]);
              }
            }
          } catch (readErr: any) {
            set({ error: readErr?.message || 'Failed to read selected file' });
          } finally {
            finish();
          }
        };
        input.click();
      });

    set({ loading: true, error: null });
    try {
      if (isDesktopRuntime()) {
        const paths = await nativeFileSystemAdapter.pickFiles('Attach Context Files', [
          {
            name: 'Supported Documents',
            extensions: ['md', 'markdown', 'txt', 'docx', 'rtf', 'html', 'htm', 'fountain'],
          },
        ]);
        for (const filePath of paths) {
          try {
            const { name, content } = await extractTextFromNativePath(filePath);
            if (!isContextSupportedFile(name)) {
              set({ error: `Unsupported file format: "${name}".` });
              continue;
            }
            if (!content.trim()) {
              set({ error: `File "${name}" contains no readable text.` });
              continue;
            }
            get().attachFile(`external://${name}`, name, content);
          } catch (fileErr: any) {
            set({
              error: `Failed to read "${filePath}": ${fileErr?.message || 'Unknown error'}`,
            });
          }
        }
        set({ loading: false });
        return;
      }

      await pickViaFileInput();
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
