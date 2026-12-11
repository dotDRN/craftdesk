import {
  toolExecutorRegistry,
  type ToolHandler,
  type ToolExecutionContext,
} from './ToolExecutorRegistry';
import { assertSafeRelativePath } from './PathGuard';
import {
  useWorkspaceStore,
  type WorkspaceFile,
  type WorkspaceFolder,
} from '../../stores/useWorkspaceStore';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useContextStore, isContextSupportedFile } from '../../stores/useContextStore';
import { captureDocumentBlocks } from '../editor/DocumentBlockIndexer';
import { applyOperationsToCanonical } from '../editor/canonicalPatchApplier';
import type { AIEditorOperation } from '../editor/aiEditorOperationTypes';
import { formatRegistry } from '../../features/formats/FormatRegistry';
import {
  createEmptyDocument,
  extractCanonicalPlainText,
  extractNodeText,
  type CanonicalDocument,
} from '../../features/formats/CanonicalDocument';
import { getParentPath } from '../filesystem/IFileSystemAdapter';
import { extractDocxPlainText } from '../../features/formats/extractContextFileText';
import {
  getFileSystemAdapter,
  hasReadableFileTarget,
  hasWritableFileTarget,
  resolveFileTarget,
} from '../filesystem/fileSystemProvider';
import { workspaceIndexSync } from '../filesystem/WorkspaceIndexSync';

function parseBlockNum(blockId: string | undefined, fallback: number): number {
  if (!blockId) return fallback;
  const m = /^b(\d+)$/i.exec(blockId.trim());
  return m ? parseInt(m[1], 10) : fallback;
}

async function readWorkspaceFileText(file: WorkspaceFile): Promise<string> {
  const openTab = useWorkspaceStore
    .getState()
    .openTabs.find((t) => t.path === file.path);
  if (openTab?.canonicalContent) {
    return extractCanonicalPlainText(openTab.canonicalContent);
  }
  if (!hasReadableFileTarget(file)) {
    throw new Error(`File "${file.path}" does not have a readable target.`);
  }
  const adapter = formatRegistry.getAdapterForExtension(file.name);
  const lower = file.name.toLowerCase();
  const isDocx = lower.endsWith('.docx');
  const isBinary = Boolean(adapter?.isBinary) || isDocx;
  const fsAdapter = getFileSystemAdapter(file);
  const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinary });

  if (isDocx) {
    return res.binaryContent && res.binaryContent.byteLength > 0
      ? await extractDocxPlainText(res.binaryContent, file.name)
      : '';
  }
  if (isBinary && adapter) {
    if (res.binaryContent && res.binaryContent.byteLength > 0) {
      const canonical = await adapter.import(res.binaryContent);
      return extractCanonicalPlainText(canonical);
    }
    return '';
  }
  if ((lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')) && adapter) {
    const canonical = await adapter.import(res.content);
    return extractCanonicalPlainText(canonical);
  }
  return res.content;
}

async function readWorkspaceFileCanonical(
  file: WorkspaceFile,
): Promise<{ canonical: CanonicalDocument; lastModified: number }> {
  const openTab = useWorkspaceStore
    .getState()
    .openTabs.find((t) => t.path === file.path);
  if (openTab?.canonicalContent) {
    return {
      canonical: openTab.canonicalContent,
      lastModified: openTab.loadedLastModified || openTab.diskBaselineTimestamp || Date.now(),
    };
  }
  if (!hasReadableFileTarget(file)) {
    throw new Error(`File "${file.path}" cannot be read.`);
  }
  const adapter = formatRegistry.getAdapterForExtension(file.name);
  const isBinary = Boolean(adapter?.isBinary);
  const fsAdapter = getFileSystemAdapter(file);
  const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinary });

  if (!adapter) {
    const lines = res.content.replace(/\r\n/g, '\n').split(/\n\n+/);
    return {
      canonical: {
        type: 'document',
        children: lines.map((l) => ({
          type: 'paragraph',
          children: [{ type: 'text', text: l }],
        })),
      },
      lastModified: res.lastModified,
    };
  }

  if (isBinary) {
    const canonical =
      res.binaryContent && res.binaryContent.byteLength > 0
        ? await adapter.import(res.binaryContent)
        : createEmptyDocument();
    return { canonical, lastModified: res.lastModified };
  }

  const canonical = await adapter.import(res.content.replace(/\r\n/g, '\n'));
  return { canonical, lastModified: res.lastModified };
}

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('`') && trimmed.endsWith('`')))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function resolveWorkspaceNodeFlexibly(
  rawPath: string,
  expectedKind: 'file' | 'folder',
): WorkspaceFile | WorkspaceFolder | null {
  const ws = useWorkspaceStore.getState();
  let safe = assertSafeRelativePath(stripWrappingQuotes(rawPath));
  const rootName = ws.rootFolder?.name;
  if (rootName && safe.toLowerCase().startsWith(`${rootName.toLowerCase()}/`)) {
    safe = safe.slice(rootName.length + 1);
  }
  const direct = ws.findNodeByRelativePath(safe);
  if (direct) {
    const isDir = 'children' in direct;
    if ((expectedKind === 'folder' && isDir) || (expectedKind === 'file' && !isDir)) {
      return direct;
    }
  }

  const tree = ws.getCompactWorkspaceTree?.() || [];
  const lower = safe.toLowerCase();
  const candidates = tree.filter((item) => item.type === expectedKind);

  // 1. Case-insensitive full path match
  const exactCI = candidates.find((c) => c.path.toLowerCase() === lower);
  if (exactCI) {
    return ws.findNodeByRelativePath(exactCI.path);
  }

  // 2. Unique basename match (e.g. "Notes.md" matching "Folder/Notes.md")
  const baseLower = lower.split('/').pop() || lower;
  const baseMatches = candidates.filter((c) => {
    const cBase = (c.path.split('/').pop() || c.path).toLowerCase();
    return cBase === baseLower;
  });
  if (baseMatches.length === 1) {
    return ws.findNodeByRelativePath(baseMatches[0].path);
  }

  // 3. Unique stem match without extension (e.g. "Notes" matching "Notes.md")
  if (!baseLower.includes('.')) {
    const stemMatches = candidates.filter((c) => {
      const cBase = (c.path.split('/').pop() || c.path).toLowerCase();
      const dotIdx = cBase.lastIndexOf('.');
      const stem = dotIdx > 0 ? cBase.slice(0, dotIdx) : cBase;
      return stem === baseLower;
    });
    if (stemMatches.length === 1) {
      return ws.findNodeByRelativePath(stemMatches[0].path);
    }
  }

  return direct;
}

function getFileOrThrow(relPath: string): WorkspaceFile {
  const safe = assertSafeRelativePath(stripWrappingQuotes(relPath));
  const node = resolveWorkspaceNodeFlexibly(safe, 'file');
  if (!node) {
    throw new Error(`File "${safe}" not found in workspace.`);
  }
  if ('children' in node) {
    throw new Error(`"${safe}" is a folder, not a file.`);
  }
  return node as WorkspaceFile;
}

function getFolderOrThrow(relPath: string): WorkspaceFolder {
  const safe = assertSafeRelativePath(relPath);
  const node = resolveWorkspaceNodeFlexibly(safe, 'folder');
  if (!node) {
    throw new Error(`Folder "${safe}" not found in workspace.`);
  }
  if (!('children' in node)) {
    throw new Error(`"${safe}" is a file, not a folder.`);
  }
  if (node.path === '') {
    throw new Error('Cannot delete or modify the workspace root folder.');
  }
  return node as WorkspaceFolder;
}

const BUILTIN_HANDLERS: ToolHandler[] = [
  // --- Editor Read ---
  {
    name: 'read_document_blocks',
    category: 'editor_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: (args) => ({
      label: `Read document blocks (${String(args.start_block_id || 'b0')}–${String(args.end_block_id || 'end')})`,
      title: 'Read Document Blocks',
      summary: 'Inspect blocks in active document',
    }),
    execute: async (args, ctx: ToolExecutionContext) => {
      const snap = captureDocumentBlocks(ctx.activeEditor, ctx.bufferVersion);
      if (snap.blocks.length === 0) {
        return { blocks: [], total_blocks: 0 };
      }
      const start = Math.max(0, parseBlockNum(args.start_block_id as string, 0));
      const end = Math.min(
        snap.blocks.length - 1,
        parseBlockNum(args.end_block_id as string | undefined, start + 25),
      );
      return {
        total_blocks: snap.blocks.length,
        blocks: snap.blocks.slice(start, end + 1).map((b) => ({
          id: b.id,
          type: b.type === 'heading' ? `h${b.level || 1}` : b.type,
          markdown: b.markdown,
        })),
      };
    },
  },
  {
    name: 'search_document',
    category: 'editor_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: (args) => ({
      label: `Search document for "${String(args.query || '')}"`,
      title: 'Search Active Document',
      summary: `Search for "${String(args.query || '')}"`,
    }),
    execute: async (args, ctx: ToolExecutionContext) => {
      const query = String(args.query || '').trim().toLowerCase();
      const snap = captureDocumentBlocks(ctx.activeEditor, ctx.bufferVersion);
      const matches = snap.blocks
        .filter((b) => b.text.toLowerCase().includes(query))
        .slice(0, 20)
        .map((b) => ({
          id: b.id,
          type: b.type === 'heading' ? `h${b.level || 1}` : b.type,
          markdown: b.markdown,
        }));
      return { query, match_count: matches.length, matches };
    },
  },
  {
    name: 'list_bookmarks',
    category: 'editor_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: () => ({
      label: 'List bookmarks in active document',
      title: 'List Document Bookmarks',
      summary: 'List all bookmarks and their block IDs',
    }),
    execute: async (_args, ctx: ToolExecutionContext) => {
      const snap = captureDocumentBlocks(ctx.activeEditor, ctx.bufferVersion);
      return {
        count: snap.bookmarks.length,
        bookmarks: snap.bookmarks,
      };
    },
  },

  // --- Workspace Read ---
  {
    name: 'list_workspace_files',
    category: 'file_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: (args) => ({
      label: args.folder_path
        ? `List files in ${String(args.folder_path)}`
        : 'List workspace files',
      title: 'List Workspace Files',
      summary: 'List files and folders in workspace',
    }),
    execute: async (args) => {
      const folder = assertSafeRelativePath(String(args.folder_path || ''), {
        allowRoot: true,
      });
      const tree = useWorkspaceStore.getState().getCompactWorkspaceTree();
      const filtered = folder
        ? tree.filter((item) => item.path === folder || item.path.startsWith(`${folder}/`))
        : tree;
      return { folder: folder || '/', entries: filtered };
    },
  },
  {
    name: 'read_file',
    category: 'file_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: (args) => ({
      label: `Read ${String(args.path || '')}`,
      title: 'Read Workspace File',
      summary: `Read contents of ${String(args.path || '')}`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.path || ''));
      const content = await readWorkspaceFileText(file);
      const { useSettingsStore } = await import('../../stores/useSettingsStore');
      const maxChars = useSettingsStore.getState().ai.readFileMaxChars;
      return {
        path: file.path,
        content: content.slice(0, maxChars),
        truncated: content.length > maxChars,
      };
    },
  },
  {
    name: 'read_file_blocks',
    category: 'file_read',
    permissionDomain: null,
    isReadOnly: true,
    describe: (args) => ({
      label: `Inspect blocks of ${String(args.path || '')}`,
      title: 'Read File Blocks',
      summary: `Read indexed blocks of ${String(args.path || '')}`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.path || ''));
      const { canonical } = await readWorkspaceFileCanonical(file);
      const children = canonical.children || [];
      if (children.length === 0) {
        return { path: file.path, total_blocks: 0, blocks: [] };
      }
      const start = Math.max(0, parseBlockNum(args.start_block_id as string, 0));
      const end = Math.min(
        children.length - 1,
        parseBlockNum(args.end_block_id as string | undefined, start + 30),
      );
      return {
        path: file.path,
        total_blocks: children.length,
        blocks: children.slice(start, end + 1).map((blk, offset) => ({
          id: `b${start + offset}`,
          type: blk.type === 'heading' ? `h${blk.level || 1}` : blk.type,
          text: extractNodeText(blk),
          ...(blk.align ? { align: blk.align } : {}),
        })),
      };
    },
  },

  // --- Workspace Manage ---
  {
    name: 'create_file',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Create ${String(args.path || '')}`,
      title: 'Confirm Create File',
      summary: `Create file "${String(args.path || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const safePath = assertSafeRelativePath(String(args.path || ''));
      const content = String(args.content_markdown || '');
      const openTab = args.open_in_editor !== false;
      const overwrite = Boolean(args.overwrite);
      const createdPath = await useWorkspaceStore
        .getState()
        .createFileWithContent(safePath, content, { openTab, overwrite });
      return { path: createdPath, created: true };
    },
  },
  {
    name: 'create_folder',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Create folder ${String(args.path || '')}`,
      title: 'Confirm Create Folder',
      summary: `Create folder "${String(args.path || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const safePath = assertSafeRelativePath(String(args.path || ''));
      const folder = await useWorkspaceStore.getState().ensureFolderPath(safePath);
      return { path: folder.path, created: true };
    },
  },
  {
    name: 'open_file',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Open ${String(args.path || '')}`,
      title: 'Confirm Open File',
      summary: `Open "${String(args.path || '')}" in editor`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.path || ''));
      await useWorkspaceStore.getState().openTab(file);
      return { path: file.path, opened: true };
    },
  },
  {
    name: 'close_file',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Close ${String(args.path || '')}`,
      title: 'Confirm Close File',
      summary: `Close tab "${String(args.path || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.path || ''));
      const ws = useWorkspaceStore.getState();
      const tab = ws.openTabs.find((t) => t.path === file.path);
      if (!tab) {
        return { path: file.path, closed: false, reason: 'File is not open.' };
      }
      if (tab.isDirty) {
        const saved = await ws.saveTabNow(file.path);
        if (!saved) {
          throw new Error(`Cannot close "${file.path}": failed to save unsaved changes.`);
        }
      }
      ws.closeTab(file.path);
      return { path: file.path, closed: true };
    },
  },
  {
    name: 'rename_file',
    category: 'file_write',
    permissionDomain: 'fileRenameAndMove',
    describe: (args) => ({
      label: `Rename ${String(args.path || '')} → ${String(args.new_name || '')}`,
      title: 'Confirm Rename File',
      summary: `Rename "${String(args.path || '')}" to "${String(args.new_name || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args, ctx) => {
      const targetArg = String(args.path || '').trim() || ctx.activeTabPath || '';
      const file = getFileOrThrow(targetArg);
      let newName = stripWrappingQuotes(String(args.new_name || ''));
      if (!newName || newName.includes('/') || newName.includes('\\')) {
        throw new Error(`Invalid new filename "${newName}".`);
      }
      // Preserve existing file extension if caller omitted one (e.g., rename "Draft.md" -> "Final")
      if (!newName.includes('.') && file.name.includes('.')) {
        const ext = file.name.slice(file.name.lastIndexOf('.'));
        newName = `${newName}${ext}`;
      }
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        await useWorkspaceStore.getState().renameFile(file, newName);
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
      return { old_path: file.path, new_name: newName };
    },
  },
  {
    name: 'rename_folder',
    category: 'file_write',
    permissionDomain: 'fileRenameAndMove',
    describe: (args) => ({
      label: `Rename folder ${String(args.path || '')} → ${String(args.new_name || '')}`,
      title: 'Confirm Rename Folder',
      summary: `Rename folder "${String(args.path || '')}" to "${String(args.new_name || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const folder = getFolderOrThrow(String(args.path || ''));
      const newName = stripWrappingQuotes(String(args.new_name || ''));
      if (!newName || newName.includes('/') || newName.includes('\\') || newName === '.' || newName === '..') {
        throw new Error(`Invalid folder name "${newName}".`);
      }
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        await useWorkspaceStore.getState().renameFolder(folder, newName);
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
      return { old_path: folder.path, new_name: newName };
    },
  },
  {
    name: 'move_file',
    category: 'file_write',
    permissionDomain: 'fileRenameAndMove',
    describe: (args) => ({
      label: `Move ${String(args.source_path || '')} → ${String(args.destination_folder || '/')}`,
      title: 'Confirm Move File',
      summary: `Move "${String(args.source_path || '')}" to "${String(args.destination_folder || '/')}"`,
      targetPath: String(args.source_path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.source_path || ''));
      const destFolder = assertSafeRelativePath(
        String(args.destination_folder || ''),
        { allowRoot: true },
      );
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        const newPath = await useWorkspaceStore.getState().moveFile(file, destFolder);
        return { old_path: file.path, new_path: newPath };
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
    },
  },
  {
    name: 'move_folder',
    category: 'file_write',
    permissionDomain: 'fileRenameAndMove',
    describe: (args) => ({
      label: `Move folder ${String(args.source_path || '')} → ${String(args.destination_folder || '/')}`,
      title: 'Confirm Move Folder',
      summary: `Move folder "${String(args.source_path || '')}" to "${String(args.destination_folder || '/')}"`,
      targetPath: String(args.source_path || ''),
    }),
    execute: async (args) => {
      const folder = getFolderOrThrow(String(args.source_path || ''));
      const destFolder = assertSafeRelativePath(
        String(args.destination_folder || ''),
        { allowRoot: true },
      );
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        const newPath = await useWorkspaceStore.getState().moveFolder(folder, destFolder);
        return { old_path: folder.path, new_path: newPath };
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
    },
  },
  {
    name: 'duplicate_file',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Duplicate ${String(args.source_path || '')} → ${String(args.destination_path || '')}`,
      title: 'Confirm Duplicate File',
      summary: `Copy "${String(args.source_path || '')}" to "${String(args.destination_path || '')}"`,
      targetPath: String(args.destination_path || ''),
    }),
    execute: async (args) => {
      const src = getFileOrThrow(String(args.source_path || ''));
      const dest = assertSafeRelativePath(String(args.destination_path || ''));
      const { canonical } = await readWorkspaceFileCanonical(src);
      const created = await useWorkspaceStore
        .getState()
        .createFileWithContent(dest, canonical, {
          openTab: Boolean(args.open_in_editor),
          overwrite: false,
        });
      return { source_path: src.path, destination_path: created };
    },
  },
  {
    name: 'duplicate_folder',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Duplicate folder ${String(args.source_path || '')} → ${String(args.destination_path || '')}`,
      title: 'Confirm Duplicate Folder',
      summary: `Copy folder "${String(args.source_path || '')}" to "${String(args.destination_path || '')}"`,
      targetPath: String(args.destination_path || ''),
    }),
    execute: async (args) => {
      const srcFolder = getFolderOrThrow(String(args.source_path || ''));
      const destRel = assertSafeRelativePath(String(args.destination_path || ''));
      const destParent = getParentPath(destRel);
      const destName = destRel.split('/').pop() || destRel;
      const createdPath = await useWorkspaceStore
        .getState()
        .copyFolder(srcFolder, destParent, destName);
      return { source_path: srcFolder.path, destination_path: createdPath };
    },
  },
  {
    name: 'convert_file_format',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `Convert ${String(args.source_path || '')} → .${String(args.target_format || '')}`,
      title: 'Confirm Format Conversion',
      summary: `Convert "${String(args.source_path || '')}" to .${String(args.target_format || '')}`,
      targetPath: String(args.source_path || ''),
    }),
    execute: async (args) => {
      const src = getFileOrThrow(String(args.source_path || ''));
      const fmt = String(args.target_format || 'md') as 'md' | 'docx' | 'rtf' | 'html' | 'txt';
      const outPath = await useWorkspaceStore
        .getState()
        .convertFileFormat(src, fmt, { openTab: Boolean(args.open_in_editor) });
      return { source_path: src.path, output_path: outPath, target_format: fmt };
    },
  },
  {
    name: 'pin_file_to_context',
    category: 'file_write',
    permissionDomain: 'fileCreateAndOpen',
    describe: (args) => ({
      label: `${args.pinned === false ? 'Unpin' : 'Pin'} ${String(args.path || '')}`,
      title: 'Confirm Context Pin',
      summary: `${args.pinned === false ? 'Unpin' : 'Pin'} "${String(args.path || '')}" in AI Context`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const file = getFileOrThrow(String(args.path || ''));
      const shouldPin = args.pinned !== false;
      const ctxStore = useContextStore.getState();
      if (!shouldPin) {
        ctxStore.detachFile(file.path);
        return { path: file.path, pinned: false };
      }
      if (!isContextSupportedFile(file.name)) {
        throw new Error(`Unsupported file format for AI context: "${file.name}".`);
      }
      const text = await readWorkspaceFileText(file);
      ctxStore.attachFile(file.path, file.name, text);
      return { path: file.path, pinned: true };
    },
  },
  {
    name: 'edit_other_file',
    category: 'file_write',
    permissionDomain: 'editOtherFiles',
    describe: (args) => ({
      label: `Edit ${String(args.path || '')}`,
      title: 'Confirm File Modification',
      summary: `Apply edits to "${String(args.path || '')}"`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args, ctx) => {
      const safePath = assertSafeRelativePath(String(args.path || ''));
      const ops = Array.isArray(args.operations)
        ? (args.operations as AIEditorOperation[])
        : [];
      if (ops.length === 0) {
        throw new Error('No edit operations provided.');
      }

      // If this file is actually the currently active open tab, use Lexical directly!
      if (ctx.activeTabPath === safePath && ctx.activeEditor) {
        await toolExecutorRegistry.executeBatch(
          ops.map((op, i) => ({
            call_id: `sub-${Date.now()}-${i}`,
            tool_name: op.type,
            arguments: op as unknown as Record<string, unknown>,
          })),
          ctx,
        );
        return { path: safePath, edited_active_tab: true };
      }

      const file = getFileOrThrow(safePath);
      if (!hasWritableFileTarget(file)) {
        throw new Error(`File "${safePath}" is not writable.`);
      }

      const { canonical, lastModified } = await readWorkspaceFileCanonical(file);
      const { document: updatedCanonical, appliedCount } =
        await applyOperationsToCanonical(canonical, ops);

      const adapter = formatRegistry.getAdapterForExtension(file.name);
      const payload = adapter
        ? await adapter.export(updatedCanonical)
        : extractCanonicalPlainText(updatedCanonical);

      const fsAdapter = getFileSystemAdapter(file);
      const writeRes = await fsAdapter.writeFile(
        resolveFileTarget(file),
        payload,
        { expectedLastModified: lastModified },
        file.path,
      );

      // Update open background tab if present
      const ws = useWorkspaceStore.getState();
      if (ws.openTabs.some((t) => t.path === safePath)) {
        ws.updateTabContent(safePath, updatedCanonical);
        ws.updateCleanSnapshot(
          safePath,
          typeof payload === 'string' ? payload : JSON.stringify(updatedCanonical),
          writeRes.newLastModified,
        );
      }

      if (import.meta.env.MODE !== 'test') {
        const activeProjId = workspaceIndexSync.getCurrentProjectId();
        const plain = extractCanonicalPlainText(updatedCanonical);
        if (activeProjId && plain.trim()) {
          workspaceIndexSync
            .syncDocument(activeProjId, safePath, file.name, plain, writeRes.newLastModified)
            .catch(() => {});
        }
      }

      return { path: safePath, applied_count: appliedCount };
    },
  },

  // --- Workspace Destructive ---
  {
    name: 'delete_file',
    category: 'file_destructive',
    permissionDomain: 'fileDelete',
    isDestructive: true,
    describe: (args) => ({
      label: `Delete file ${String(args.path || '')}`,
      title: 'Confirm File Deletion',
      summary: `Permanently delete file "${String(args.path || '')}" from workspace?`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args, ctx) => {
      const targetArg = String(args.path || '').trim() || ctx.activeTabPath || '';
      const file = getFileOrThrow(targetArg);
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        await useWorkspaceStore.getState().deleteFile(file);
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
      return { path: file.path, deleted: true };
    },
  },
  {
    name: 'delete_folder',
    category: 'file_destructive',
    permissionDomain: 'folderDelete',
    isDestructive: true,
    describe: (args) => ({
      label: `Delete folder ${String(args.path || '')}`,
      title: 'Confirm Folder Deletion',
      summary: `Permanently delete folder "${String(args.path || '')}" and all files inside it?`,
      targetPath: String(args.path || ''),
    }),
    execute: async (args) => {
      const folder = getFolderOrThrow(String(args.path || ''));
      useAIAgentStore.getState().setBusyFileOp(true);
      try {
        await useWorkspaceStore.getState().deleteFolder(folder);
      } finally {
        useAIAgentStore.getState().setBusyFileOp(false);
      }
      return { path: folder.path, deleted: true };
    },
  },
];

let registered = false;

export function registerBuiltinWorkspaceToolHandlers(): void {
  if (registered) return;
  registered = true;
  for (const handler of BUILTIN_HANDLERS) {
    toolExecutorRegistry.register(handler);
  }
}

registerBuiltinWorkspaceToolHandlers();
