import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  createEditor,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  COMMAND_PRIORITY_EDITOR,
} from 'lexical';
import type { LexicalEditor } from 'lexical';
import { HeadingNode, QuoteNode, $isHeadingNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { BottomAIBar } from '../BottomAIBar';
import { AIEditFloatingBar } from '../AIEditFloatingBar';
import { AIConfirmationModal } from '../AIConfirmationModal';
import {
  EXECUTE_AI_EDITOR_COMMANDS,
  RESTORE_AI_SNAPSHOT_COMMAND,
  executeAIEditorCommands,
  restoreCanonicalSnapshot,
} from '../plugins/aiEditorCommands';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useAIPermissionsStore } from '../../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../../stores/useAIAgentStore';
import { nativeFileSystemAdapter, type NativeFsDriver } from '../../../core/filesystem/NativeFileSystemAdapter';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function createMockStream(events: unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const ev of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
      }
      controller.close();
    },
  });
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  nativeInputValueSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function setupHeadlessEditor(paragraphs: string[]): LexicalEditor {
  const editor = createEditor({
    namespace: 'AutonomousAIEditTest',
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      CodeHighlightNode,
      AutoLinkNode,
      LinkNode,
    ],
    onError: (err) => {
      throw err;
    },
  });

  editor.registerCommand(
    EXECUTE_AI_EDITOR_COMMANDS,
    (payload) => {
      executeAIEditorCommands(editor, {
        ...payload,
        currentBufferVersion: useProposalStore.getState().currentBufferVersion,
      });
      return true;
    },
    COMMAND_PRIORITY_EDITOR,
  );

  editor.registerCommand(
    RESTORE_AI_SNAPSHOT_COMMAND,
    ({ canonical }) => {
      restoreCanonicalSnapshot(editor, canonical);
      return true;
    },
    COMMAND_PRIORITY_EDITOR,
  );

  editor.update(
    () => {
      const root = $getRoot();
      root.clear();
      for (const text of paragraphs) {
        const p = $createParagraphNode();
        p.append($createTextNode(text));
        root.append(p);
      }
    },
    { discrete: true },
  );

  return editor;
}

describe('Autonomous Google-Docs Style AI Editing & File Management', () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root;
  let editor: LexicalEditor;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    useProposalStore.getState().reset();
    useProposalStore.getState().setLiveSelection(null);
    useProposalStore.getState().setBufferVersion(1);
    useAIPermissionsStore.getState().resetDefaults();
    useAIAgentStore.getState().resetRun();
    useAIAgentStore.getState().keepChanges();

    editor = setupHeadlessEditor([
      'Harbor Confrontation',
      'Mara waited quietly.',
    ]);
    useProposalStore.getState().setActiveEditor(editor);

    useWorkspaceStore.setState({
      openTabs: [
        {
          id: 'tab-1',
          path: 'Chapter1.md',
          name: 'Chapter1.md',
          isDirty: false,
        },
      ],
      activeTabPath: 'Chapter1.md',
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = originalFetch;
    delete (window as any).__WRITING_STUDIO_NATIVE_FS__;
    useProposalStore.getState().setActiveEditor(null);
    useWorkspaceStore.setState({
      rootPath: null,
      rootHandle: null,
      rootFolder: null,
      openTabs: [],
      activeTabPath: null,
    });
  });

  function renderUI() {
    act(() => {
      root.render(
        <div>
          <AIEditFloatingBar />
          <AIConfirmationModal />
          <BottomAIBar />
        </div>,
      );
    });
  }

  it('applies in-file AI commands immediately, opens View Diff, and reverts completely on Undo All', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        createMockStream([
          { type: 'start', task_type: 'agent' },
          { type: 'intent', capability: 'agent', emits_proposal: false },
          {
            type: 'tool_call',
            call_id: 'c1',
            tool_name: 'format_blocks',
            arguments: { block_ids: ['b0'], block_type: 'h1' },
            is_read_only: false,
            is_destructive: false,
            requires_confirmation: false,
          },
          {
            type: 'tool_call',
            call_id: 'c2',
            tool_name: 'replace_block',
            arguments: {
              block_id: 'b1',
              content_markdown: 'Mara clenched her fist around the **brass key**.',
            },
            is_read_only: false,
            is_destructive: false,
            requires_confirmation: false,
          },
          { type: 'token', content: 'Formatted heading and updated paragraph.' },
          { type: 'done' },
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    globalThis.fetch = fetchMock;

    renderUI();

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    act(() => {
      setReactInputValue(input, 'Make the title H1 and make b1 tenser');
    });

    await act(async () => {
      submitBtn.click();
    });

    // Verify request payload included document_blocks & permissions
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const reqBody = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(reqBody.editor_scope.document_blocks).toHaveLength(2);
    expect(reqBody.permissions.inFileEdits).toBe('auto_apply');

    // Editor updated immediately
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect($isHeadingNode(children[0])).toBe(true);
      expect(children[1].getTextContent()).toBe('Mara clenched her fist around the brass key.');
    });

    // Floating bar appeared
    const floatingBar = container.querySelector('[data-testid="ai-edit-floating-bar"]');
    expect(floatingBar).not.toBeNull();
    expect(floatingBar?.textContent).toContain('AI applied 2 edits');

    // View Diff opens diff modal
    const diffBtn = container.querySelector('[data-testid="ai-edit-diff-btn"]') as HTMLButtonElement;
    act(() => {
      diffBtn.click();
    });
    expect(container.querySelector('[data-testid="ai-edit-diff-modal"]')).not.toBeNull();

    // Undo All reverts document to original state & closes modal/bar
    const undoBtn = container.querySelector('[data-testid="ai-diff-undo-btn"]') as HTMLButtonElement;
    act(() => {
      undoBtn.click();
    });

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect($isHeadingNode(children[0])).toBe(false);
      expect(children[0].getTextContent()).toBe('Harbor Confrontation');
      expect(children[1].getTextContent()).toBe('Mara waited quietly.');
    });
    expect(container.querySelector('[data-testid="ai-edit-floating-bar"]')).toBeNull();
  });

  it('gates delete_file behind AIConfirmationModal in standard mode and bypasses it in Turbo mode', async () => {
    (window as any).__WRITING_STUDIO_NATIVE_FS__ = true;
    const files = new Map<string, string>([
      ['D:/TestWS/Chapter1.md', 'Harbor Confrontation'],
      ['D:/TestWS/OldDraft.md', 'Delete me'],
    ]);
    const driver: NativeFsDriver = {
      async pickDirectory() {
        return 'D:/TestWS';
      },
      async pickSaveFile() {
        return null;
      },
      async readTextFile(p) {
        return files.get(p) || '';
      },
      async readBinaryFile() {
        return new Uint8Array();
      },
      async writeTextFile(p, c) {
        files.set(p, c);
      },
      async writeBinaryFile() {},
      async stat() {
        return { mtime: Date.now() };
      },
      async exists(p) {
        return p === 'D:/TestWS' || files.has(p);
      },
      async readDir(p) {
        const prefix = p.endsWith('/') ? p : `${p}/`;
        const seen = new Map<string, boolean>();
        for (const k of files.keys()) {
          if (k.startsWith(prefix)) {
            const rest = k.slice(prefix.length);
            if (!rest) continue;
            const firstSeg = rest.split('/')[0];
            if (rest.includes('/')) {
              seen.set(firstSeg, true);
            } else if (!seen.has(firstSeg)) {
              seen.set(firstSeg, false);
            }
          }
        }
        return Array.from(seen.entries()).map(([name, isDirectory]) => ({
          name,
          isDirectory,
          isFile: !isDirectory,
        }));
      },
      async mkdir() {},
      async rename(oldPath, newPath) {
        const val = files.get(oldPath);
        if (val !== undefined) {
          files.delete(oldPath);
          files.set(newPath, val);
        }
      },
      async remove(p) {
        files.delete(p);
      },
    };
    nativeFileSystemAdapter.setDriver(driver);
    await useWorkspaceStore.getState().openWorkspaceByPath!('D:/TestWS');

    const sseDelete = () =>
      new Response(
        createMockStream([
          { type: 'start', task_type: 'agent' },
          {
            type: 'tool_call',
            call_id: 'del-call-1',
            tool_name: 'delete_file',
            arguments: { path: 'OldDraft.md' },
            is_read_only: false,
            is_destructive: true,
            requires_confirmation: true,
          },
          { type: 'done' },
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      );

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(sseDelete())
      .mockResolvedValueOnce(sseDelete());

    renderUI();
    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    // 1. Standard mode: prompts confirmation modal
    act(() => {
      setReactInputValue(input, 'Delete OldDraft.md');
    });
    await act(async () => {
      submitBtn.click();
      await vi.waitFor(() => {
        expect(container.querySelector('[data-testid="ai-confirmation-modal"]')).not.toBeNull();
      });
      // Approve deletion
      const approveBtn = container.querySelector('[data-testid="ai-confirm-approve-btn"]') as HTMLButtonElement;
      approveBtn.click();
    });
    await vi.waitFor(() => {
      expect(files.has('D:/TestWS/OldDraft.md')).toBe(false);
      expect(container.querySelector('[data-testid="bottom-ai-input"]')).not.toBeNull();
    });

    // 2. Enable Turbo mode -> badge appears & deletion skips confirmation modal
    files.set('D:/TestWS/OldDraft.md', 'Delete me again');
    await useWorkspaceStore.getState().refreshWorkspace();
    act(() => {
      useAIPermissionsStore.getState().setTurboMode(true);
    });
    expect(container.querySelector('[data-testid="bottom-ai-turbo-badge"]')).not.toBeNull();

    const input2 = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input2, 'Delete OldDraft.md');
    });
    await act(async () => {
      const btn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;
      btn.click();
    });
    await vi.waitFor(() => {
      expect(files.has('D:/TestWS/OldDraft.md')).toBe(false);
      expect(container.querySelector('[data-testid="bottom-ai-input"]')).not.toBeNull();
    });
    expect(container.querySelector('[data-testid="ai-confirmation-modal"]')).toBeNull();
  });

  it('executes multi-step read_file -> /api/ai/interact/continue -> replace_block loop', async () => {
    (window as any).__WRITING_STUDIO_NATIVE_FS__ = true;
    const files = new Map<string, string>([
      ['D:/TestWS/Lore.md', 'Secret phrase: Silver Compass'],
    ]);
    const driver: NativeFsDriver = {
      async pickDirectory() {
        return 'D:/TestWS';
      },
      async pickSaveFile() {
        return null;
      },
      async readTextFile(p) {
        return files.get(p) || '';
      },
      async readBinaryFile() {
        return new Uint8Array();
      },
      async writeTextFile(p, c) {
        files.set(p, c);
      },
      async writeBinaryFile() {},
      async stat() {
        return { mtime: Date.now() };
      },
      async exists(p) {
        return p === 'D:/TestWS' || files.has(p);
      },
      async readDir() {
        return [{ name: 'Lore.md', isDirectory: false, isFile: true }];
      },
      async mkdir() {},
      async rename() {},
      async remove() {},
    };
    nativeFileSystemAdapter.setDriver(driver);
    await useWorkspaceStore.getState().openWorkspaceByPath!('D:/TestWS');

    const fetchMock = vi
      .fn()
      // Turn 1: /api/ai/interact -> read_file + awaiting_tool_results
      .mockResolvedValueOnce(
        new Response(
          createMockStream([
            { type: 'start', task_type: 'agent' },
            {
              type: 'tool_call',
              call_id: 'read-1',
              tool_name: 'read_file',
              arguments: { path: 'Lore.md' },
              is_read_only: true,
              is_destructive: false,
              requires_confirmation: false,
            },
            {
              type: 'awaiting_tool_results',
              run_id: 'run_abc123',
              step: 1,
              max_steps: 6,
              pending_call_ids: ['read-1'],
            },
            { type: 'done', awaiting_continuation: true, run_id: 'run_abc123' },
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      )
      // Turn 2: /api/ai/interact/continue -> replace_block
      .mockResolvedValueOnce(
        new Response(
          createMockStream([
            { type: 'start', task_type: 'agent' },
            {
              type: 'tool_call',
              call_id: 'edit-1',
              tool_name: 'replace_block',
              arguments: {
                block_id: 'b1',
                content_markdown: 'Mara whispered: Silver Compass.',
              },
              is_read_only: false,
              is_destructive: false,
              requires_confirmation: false,
            },
            { type: 'token', content: 'Updated b1 from Lore.md.' },
            { type: 'done' },
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );

    globalThis.fetch = fetchMock;
    renderUI();

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    act(() => {
      setReactInputValue(input, 'Read Lore.md and update b1 with the secret phrase');
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/ai/interact/continue');
    const contBody = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(contBody.run_id).toBe('run_abc123');
    expect(contBody.tool_results[0].ok).toBe(true);
    expect(contBody.tool_results[0].result.content).toContain('Silver Compass');

    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()[1].getTextContent()).toBe(
        'Mara whispered: Silver Compass.',
      );
    });
  });

  it('operates as an agent-only bar (no mode dropdown) and writes into an empty document without leading blank blocks', async () => {
    editor.update(
      () => {
        const rootNode = $getRoot();
        rootNode.clear();
        rootNode.append($createParagraphNode());
      },
      { discrete: true },
    );

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        createMockStream([
          { type: 'start', task_type: 'agent' },
          {
            type: 'tool_call',
            call_id: 'ins-empty-1',
            tool_name: 'insert_blocks',
            arguments: {
              anchor_block_id: 'b0',
              position: 'after',
              content_markdown: '## Summary\n\nQuarterly revenue rose 24%.',
            },
            is_read_only: false,
            is_destructive: false,
            requires_confirmation: false,
          },
          { type: 'token', content: 'Applied edits directly to the document.' },
          { type: 'done' },
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    globalThis.fetch = fetchMock;

    renderUI();

    // Mode selector dropdown should be removed so the bar is a dedicated autonomous agent
    expect(container.querySelector('[data-testid="bottom-ai-mode-select"]')).toBeNull();

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    act(() => {
      setReactInputValue(input, 'Write a short summary of the attached file in this file');
    });
    await act(async () => {
      submitBtn.click();
    });

    const sentBody = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(sentBody.mode).toBe('agent');

    // Empty paragraph b0 was replaced cleanly with Heading + Summary paragraph (no blank block before it)
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(2);
      expect($isHeadingNode(children[0])).toBe(true);
      expect(children[0].getTextContent()).toBe('Summary');
      expect(children[1].getTextContent()).toBe('Quarterly revenue rose 24%.');
    });

    // Floating bar appears and Undo All restores the empty document
    const floatingBar = container.querySelector('[data-testid="ai-edit-floating-bar"]');
    expect(floatingBar).not.toBeNull();
    const undoBtn = container.querySelector('[data-testid="ai-edit-undo-btn"]') as HTMLButtonElement;
    act(() => {
      undoBtn.click();
    });

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      expect(children[0].getTextContent()).toBe('');
    });
  });

  it('surfaces real error details instead of generic applied text when delete_file fails', async () => {
    useAIPermissionsStore.getState().setTurboMode(true);
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        createMockStream([
          { type: 'start', task_type: 'agent' },
          {
            type: 'tool_call',
            call_id: 'del-missing-1',
            tool_name: 'delete_file',
            arguments: { path: 'NonExistent.md' },
            is_read_only: false,
            is_destructive: true,
            requires_confirmation: false,
          },
          { type: 'token', content: 'Applied edits directly to the document.' },
          { type: 'done' },
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );

    renderUI();

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    act(() => {
      setReactInputValue(input, 'Delete NonExistent.md');
    });
    await act(async () => {
      submitBtn.click();
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain('NonExistent.md');
      expect(container.textContent).not.toContain('Applied edits directly to the document.');
    });
  });
});
