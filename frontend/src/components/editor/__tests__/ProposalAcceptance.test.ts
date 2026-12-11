import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  createEditor,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  $insertNodes,
  COMMAND_PRIORITY_EDITOR,
  UNDO_COMMAND,
} from 'lexical';
import type { LexicalEditor } from 'lexical';
import { registerHistory, createEmptyHistoryState } from '@lexical/history';
import type { HistoryState } from '@lexical/history';
import {
  APPLY_PROPOSAL_COMMAND,
  restoreSnapshotSelection,
  insertProposalText,
} from '../plugins/proposalCommands';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { lexicalToCanonical } from '../../../features/editor/CanonicalLexicalConverter';
import { DocxFormatAdapter } from '../../../features/formats/adapters/DocxFormatAdapter';
import { ProposalPanel } from '../../proposal/ProposalPanel';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import type { SelectionSnapshot } from '../../../types/selection';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Proposal Acceptance & Stale Protection', () => {
  let editor: LexicalEditor;
  let historyState: HistoryState;
  let container: HTMLDivElement;
  let root: Root;

  const initialText = 'The quick brown fox jumps over the lazy dog.';

  const createMockSnapshot = (overrides?: Partial<SelectionSnapshot>): SelectionSnapshot => ({
    id: 'snap-test-1',
    originalText: 'brown fox',
    nodeKeys: ['node-1'],
    startOffset: 10,
    endOffset: 19,
    contextBefore: 'The quick ',
    contextAfter: ' jumps over the lazy dog.',
    bufferVersion: 1,
    timestamp: Date.now(),
    ...overrides,
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    useProposalStore.getState().reset();
    useProposalStore.getState().setBufferVersion(1);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    // Initialize Lexical headless editor with history
    editor = createEditor();
    historyState = createEmptyHistoryState();
    registerHistory(editor, historyState, 0);

    // Register APPLY_PROPOSAL_COMMAND as implemented in ProposalPlugin
    editor.registerCommand(
      APPLY_PROPOSAL_COMMAND,
      ({ proposedText, snapshot }) => {
        const store = useProposalStore.getState();
        if (store.currentBufferVersion !== snapshot.bufferVersion) {
          return false;
        }

        editor.update(
          () => {
            const restored = restoreSnapshotSelection(snapshot);
            if (!restored) {
              return;
            }
            $insertNodes([$createTextNode(proposedText)]);
          },
          { tag: 'ai-proposal-apply', discrete: true },
        );
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    // Populate initial editor state
    editor.update(
      () => {
        const rootNode = $getRoot();
        rootNode.clear();
        const paragraph = $createParagraphNode();
        const textNode = $createTextNode(initialText);
        paragraph.append(textNode);
        rootNode.append(paragraph);
      },
      { discrete: true },
    );

    // Allow baseline editor state to settle in history
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  describe('Lexical Command & Atomic Transactions', () => {
    it('replaces targeted selection in a single atomic update', () => {
      const snapshot = createMockSnapshot();
      const payload = {
        snapshot,
        proposedText: 'emerald dragon',
      };

      const applied = editor.dispatchCommand(APPLY_PROPOSAL_COMMAND, payload);
      expect(applied).toBe(true);

      const content = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(content).toBe('The quick emerald dragon jumps over the lazy dog.');
    });

    it('reverts replacement back to exact original text in a single undo step', async () => {
      const snapshot = createMockSnapshot();
      const payload = {
        snapshot,
        proposedText: 'emerald dragon',
      };

      // Apply the proposal
      editor.dispatchCommand(APPLY_PROPOSAL_COMMAND, payload);

      const modifiedContent = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(modifiedContent).toBe('The quick emerald dragon jumps over the lazy dog.');

      // Wait for history state registration
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Execute single undo command
      editor.dispatchCommand(UNDO_COMMAND, undefined);

      // Wait for Lexical setEditorState to flush
      await new Promise((resolve) => setTimeout(resolve, 20));

      const restoredContent = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(restoredContent).toBe(initialText);
    });

    it('rejects proposal application when buffer is stale', () => {
      // Simulate buffer version advancement (e.g. user typed in editor)
      useProposalStore.getState().setBufferVersion(2);

      const staleSnapshot = createMockSnapshot({ bufferVersion: 1 });
      const payload = {
        snapshot: staleSnapshot,
        proposedText: 'emerald dragon',
      };

      const applied = editor.dispatchCommand(APPLY_PROPOSAL_COMMAND, payload);
      expect(applied).toBe(false);

      const content = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(content).toBe(initialText);
    });

    it('inserts proposal text when snapshot has empty originalText (e.g. Insert as Proposal from Chat)', () => {
      const emptySnapshot = createMockSnapshot({
        originalText: '',
        nodeKeys: [],
        startOffset: 0,
        endOffset: 0,
      });

      const applied = editor.dispatchCommand(APPLY_PROPOSAL_COMMAND, {
        snapshot: emptySnapshot,
        proposedText: ' Appended from chat.',
      });
      expect(applied).toBe(true);

      const content = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(content).toBe(`${initialText} Appended from chat.`);
    });
  });

  describe('ProposalPanel Component Integration', () => {
    it('dispatches acceptance, updates workspace dirty state, and closes panel', () => {
      const onAcceptProposal = vi.fn();
      const snapshot = createMockSnapshot();

      // Configure workspace store with an active tab
      useWorkspaceStore.setState({
        activeTabPath: 'test.md',
        openTabs: [
          {
            path: 'test.md',
            name: 'test.md',
            handle: null,
            parentHandle: null,
            isDirty: false,
          },
        ],
      });

      act(() => {
        useProposalStore.getState().setSnapshot(snapshot);
        useProposalStore.getState().setProposedText('emerald dragon');
        useProposalStore.getState().setActiveEditor(editor);
      });

      act(() => {
        root.render(React.createElement(ProposalPanel, { onAcceptProposal }));
      });

      const acceptButton = container.querySelector(
        'button:has(svg.lucide-check)',
      ) as HTMLButtonElement;
      expect(acceptButton).not.toBeNull();
      expect(acceptButton.disabled).toBe(false);

      act(() => {
        acceptButton.click();
      });

      expect(onAcceptProposal).toHaveBeenCalledWith('emerald dragon', snapshot);

      // Verify workspace marked dirty
      const activeTab = useWorkspaceStore
        .getState()
        .openTabs.find((t) => t.path === 'test.md');
      expect(activeTab?.isDirty).toBe(true);

      // Verify editor content was replaced
      const content = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(content).toBe('The quick emerald dragon jumps over the lazy dog.');

      // Verify panel closed and reset
      expect(useProposalStore.getState().isPanelOpen).toBe(false);
      expect(useProposalStore.getState().activeSnapshot).toBeNull();
    });

    it('disables Accept button and displays warning banner when buffer is stale', () => {
      const snapshot = createMockSnapshot({ bufferVersion: 1 });

      act(() => {
        useProposalStore.getState().setSnapshot(snapshot);
        useProposalStore.getState().setProposedText('emerald dragon');
        // Simulate external edit setting currentBufferVersion to 2
        useProposalStore.getState().setBufferVersion(2);
      });

      act(() => {
        root.render(React.createElement(ProposalPanel));
      });

      // Verify warning banner
      const alert = container.querySelector('[role="alert"]');
      expect(alert).not.toBeNull();
      expect(alert?.textContent).toContain('Document changed during generation.');
      expect(alert?.textContent).toContain(
        'The targeted text was edited while this proposal was being created.',
      );

      // Verify Copy to Clipboard button is present
      const copyButton = alert?.querySelector('button');
      expect(copyButton?.textContent).toContain('Copy to Clipboard');

      // Verify Accept button is disabled
      const acceptButton = container.querySelector(
        'button:has(svg.lucide-check)',
      ) as HTMLButtonElement;
      expect(acceptButton.disabled).toBe(true);
    });

    it('copies proposed text to clipboard when copy button is clicked', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
        writable: true,
      });

      const snapshot = createMockSnapshot({ bufferVersion: 1 });

      act(() => {
        useProposalStore.getState().setSnapshot(snapshot);
        useProposalStore.getState().setProposedText('emerald dragon');
        useProposalStore.getState().setBufferVersion(2); // Stale
      });

      act(() => {
        root.render(React.createElement(ProposalPanel));
      });

      const copyButton = container.querySelector(
        'button:has(svg.lucide-copy)',
      ) as HTMLButtonElement;
      expect(copyButton).not.toBeNull();

      await act(async () => {
        copyButton.click();
      });

      expect(writeTextMock).toHaveBeenCalledWith('emerald dragon');
      expect(copyButton.textContent).toContain('Copied!');
    });

    it('leaves document intact and closes panel on Reject', () => {
      const onRejectProposal = vi.fn();
      const snapshot = createMockSnapshot();

      act(() => {
        useProposalStore.getState().setSnapshot(snapshot);
        useProposalStore.getState().setProposedText('emerald dragon');
        useProposalStore.getState().setActiveEditor(editor);
      });

      act(() => {
        root.render(React.createElement(ProposalPanel, { onRejectProposal }));
      });

      const rejectButton = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.includes('Reject'),
      );
      expect(rejectButton).toBeDefined();

      act(() => {
        rejectButton?.click();
      });

      expect(onRejectProposal).toHaveBeenCalled();

      // Document remains untouched
      const content = editor.getEditorState().read(() => $getRoot().getTextContent());
      expect(content).toBe(initialText);

      // Panel closed
      expect(useProposalStore.getState().isPanelOpen).toBe(false);
      expect(useProposalStore.getState().activeSnapshot).toBeNull();
    });
  });

  describe('Multi-Paragraph & DOCX Proposal Insertion', () => {
    it('expands multi-line Markdown proposals into separate Lexical block nodes and exports valid DOCX paragraphs', async () => {
      const richEditor = createEditor({
        nodes: [HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode, CodeHighlightNode],
      });

      richEditor.update(
        () => {
          const rootNode = $getRoot();
          rootNode.clear();
          const emptyP = $createParagraphNode();
          rootNode.append(emptyP);
          emptyP.selectEnd();
        },
        { discrete: true },
      );

      richEditor.update(
        () => {
          insertProposalText(
            '## Scene Revision\n\n**Captain Vance** paused.\nThe bells echoed across Oakhaven.\n\n- Cloak fastened\n- Lantern lit',
            richEditor,
          );
        },
        { discrete: true },
      );

      const children = richEditor.getEditorState().read(() =>
        $getRoot()
          .getChildren()
          .map((n) => ({ type: n.getType(), text: n.getTextContent() })),
      );

      // Should create HeadingNode, two distinct ParagraphNodes, and a ListNode (no giant single TextNode with \n)
      expect(children.length).toBe(4);
      expect(children[0]).toEqual({ type: 'heading', text: 'Scene Revision' });
      expect(children[1]).toEqual({ type: 'paragraph', text: 'Captain Vance paused.' });
      expect(children[2]).toEqual({ type: 'paragraph', text: 'The bells echoed across Oakhaven.' });
      expect(children[3].type).toBe('list');

      // Ensure DOCX round-trip preserves all distinct blocks cleanly
      const canonical = lexicalToCanonical(richEditor);
      const docxAdapter = new DocxFormatAdapter();
      const buffer = await docxAdapter.export(canonical);
      const reimported = await docxAdapter.import(buffer);
      const flatTexts = reimported.children.map((c) =>
        'children' in c ? c.children.map((t) => ('text' in t ? t.text : '')).join('') : '',
      );
      expect(flatTexts.join(' ')).toContain('Scene Revision');
      expect(flatTexts.join(' ')).toContain('Captain Vance paused.');
      expect(flatTexts.join(' ')).toContain('The bells echoed across Oakhaven.');
    });
  });
});
