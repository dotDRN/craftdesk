import { describe, it, expect, beforeEach } from 'vitest';
import {
  createEditor,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  UNDO_COMMAND,
  COMMAND_PRIORITY_EDITOR,
} from 'lexical';
import type { LexicalEditor } from 'lexical';
import { registerHistory, createEmptyHistoryState } from '@lexical/history';
import { HeadingNode, QuoteNode, $isHeadingNode, $isQuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode, $isListNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { TableNode, TableRowNode, TableCellNode, $isTableNode } from '@lexical/table';
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode';
import { CalloutNode, $isCalloutNode } from '../nodes/CalloutNode';
import { PageBreakNode, $isPageBreakNode } from '../nodes/PageBreakNode';
import { BookmarkNode } from '../nodes/BookmarkNode';
import { FootnoteRefNode } from '../nodes/FootnoteRefNode';
import { TableOfContentsNode, $isTableOfContentsNode } from '../nodes/TableOfContentsNode';
import { ImageNode } from '../nodes/ImageNode';
import { MarkdownFormatAdapter } from '../../../features/formats/adapters/MarkdownFormatAdapter';
import { DocxFormatAdapter } from '../../../features/formats/adapters/DocxFormatAdapter';
import {
  EXECUTE_AI_EDITOR_COMMANDS,
  RESTORE_AI_SNAPSHOT_COMMAND,
  executeAIEditorCommands,
  restoreCanonicalSnapshot,
} from '../plugins/aiEditorCommands';
import { captureDocumentBlocks } from '../../../core/editor/DocumentBlockIndexer';
import { lexicalToCanonical } from '../../../features/editor/CanonicalLexicalConverter';
import { applyOperationsToCanonical } from '../../../core/editor/canonicalPatchApplier';

function setupEditor(paragraphs: string[]) {
  const editor = createEditor({
    namespace: 'AIEditorCommandsTest',
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      CodeHighlightNode,
      AutoLinkNode,
      LinkNode,
      TableNode,
      TableRowNode,
      TableCellNode,
      HorizontalRuleNode,
      CalloutNode,
      PageBreakNode,
      BookmarkNode,
      FootnoteRefNode,
      TableOfContentsNode,
      ImageNode,
    ],
    onError: (err) => {
      throw err;
    },
  });

  const historyState = createEmptyHistoryState();
  registerHistory(editor, historyState, 0);

  editor.registerCommand(
    EXECUTE_AI_EDITOR_COMMANDS,
    (payload) => {
      executeAIEditorCommands(editor, payload);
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

describe('AIEditorCommands & CanonicalPatchApplier', () => {
  let editor: LexicalEditor;

  beforeEach(async () => {
    editor = setupEditor([
      'The Harbor Incident',
      'Mara stared at the burned manifest on the desk.',
      'Julian stood silently near the window.',
      'Note: verify timeline later.',
    ]);
    await new Promise((r) => setTimeout(r, 30));
  });

  it('executes batch replace, format_blocks, insert_blocks, delete_blocks, and find_and_replace atomically', async () => {
    const snap = captureDocumentBlocks(editor, 1);
    let result: any;

    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      expectedBufferVersion: 1,
      currentBufferVersion: 1,
      commands: [
        { type: 'format_blocks', block_ids: ['b0'], block_type: 'h1' },
        { type: 'replace_block', block_id: 'b1', content_markdown: 'Mara gripped the **charred manifest**.' },
        { type: 'delete_blocks', block_ids: ['b3'] },
        { type: 'insert_blocks', anchor_block_id: 'b2', position: 'after', content_markdown: '- Clues\n- Suspects' },
        { type: 'find_and_replace', find: 'Julian', replace: 'Captain Julian', replace_all: true },
      ],
      onResult: (res) => {
        result = res;
      },
    });

    expect(result.ok).toBe(true);
    expect(result.appliedCount).toBe(5);

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(4);
      expect($isHeadingNode(children[0])).toBe(true);
      expect(children[0].getTextContent()).toBe('The Harbor Incident');
      expect(children[1].getTextContent()).toBe('Mara gripped the charred manifest.');
      expect(children[2].getTextContent()).toBe('Captain Julian stood silently near the window.');
      expect($isListNode(children[3])).toBe(true);
      expect(children[3].getTextContent()).toContain('Clues');
    });

    await new Promise((r) => setTimeout(r, 30));

    // Single Ctrl+Z reverts the entire AI batch atomically
    editor.dispatchCommand(UNDO_COMMAND, undefined);
    await new Promise((r) => setTimeout(r, 30));
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(4);
      expect(children[0].getTextContent()).toBe('The Harbor Incident');
      expect($isHeadingNode(children[0])).toBe(false);
      expect(children[1].getTextContent()).toBe('Mara stared at the burned manifest on the desk.');
      expect(children[2].getTextContent()).toBe('Julian stood silently near the window.');
      expect(children[3].getTextContent()).toBe('Note: verify timeline later.');
    });
  });

  it('supports format_inline, reorder_blocks, replace_block_range, and RESTORE_AI_SNAPSHOT_COMMAND', () => {
    const snap = captureDocumentBlocks(editor, 1);
    let result: any;

    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      commands: [
        { type: 'format_inline', block_id: 'b1', target_text: 'burned manifest', marks: ['bold', 'italic'], action: 'add' },
        { type: 'reorder_blocks', block_ids: ['b3'], target_anchor_id: 'b0', position: 'after' },
      ],
      onResult: (res) => {
        result = res;
      },
    });

    expect(result.ok).toBe(true);
    const canonicalAfter = lexicalToCanonical(editor);
    expect(canonicalAfter.children[1].children[0]).toMatchObject({
      text: 'Note: verify timeline later.',
    });
    const movedB1 = canonicalAfter.children[2];
    expect(movedB1.children.some((c: any) => c.text === 'burned manifest' && c.marks?.includes('bold'))).toBe(true);

    // Restore pre-edit snapshot (Undo All button behavior)
    editor.dispatchCommand(RESTORE_AI_SNAPSHOT_COMMAND, {
      canonical: result.beforeCanonical,
    });

    const restoredCanonical = lexicalToCanonical(editor);
    expect(restoredCanonical.children[1].children[0]).toMatchObject({
      text: 'Mara stared at the burned manifest on the desk.',
    });
    expect(restoredCanonical.children[3].children[0]).toMatchObject({
      text: 'Note: verify timeline later.',
    });
  });

  it('rejects stale targeted blocks if user edited them before AI command arrived', () => {
    const snap = captureDocumentBlocks(editor, 1);

    // Simulate user editing block b1
    editor.update(
      () => {
        const b1 = $getRoot().getChildren()[1] as any;
        b1.getFirstChild().setTextContent('User manually rewrote this line.');
      },
      { discrete: true },
    );

    let result: any;
    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      expectedBufferVersion: 1,
      currentBufferVersion: 2,
      commands: [{ type: 'replace_block', block_id: 'b1', content_markdown: 'AI overwrite' }],
      onResult: (res) => {
        result = res;
      },
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('b1');
    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()[1].getTextContent()).toBe('User manually rewrote this line.');
    });
  });

  it('supports format_blocks for quote and alignment, and replace_document', () => {
    const snap = captureDocumentBlocks(editor, 1);
    let result: any;
    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      commands: [
        { type: 'format_blocks', block_ids: ['b2'], block_type: 'quote', alignment: 'center' },
      ],
      onResult: (res) => {
        result = res;
      },
    });
    expect(result.ok).toBe(true);
    editor.getEditorState().read(() => {
      const q = $getRoot().getChildren()[2] as any;
      expect($isQuoteNode(q)).toBe(true);
      expect(q.getFormatType()).toBe('center');
    });

    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      commands: [{ type: 'replace_document', content_markdown: '# Fresh Start\n\nNew opening.' }],
      onResult: (res) => {
        result = res;
      },
    });
    expect(result.ok).toBe(true);
    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(2);
      expect($getRoot().getChildren()[0].getTextContent()).toBe('Fresh Start');
    });
  });

  it('patches CanonicalDocument directly for closed files', async () => {
    const doc = lexicalToCanonical(editor);
    const patched = await applyOperationsToCanonical(doc, [
      { type: 'format_blocks', block_ids: ['b0'], block_type: 'h2' },
      { type: 'find_and_replace', find: 'Julian', replace: 'Elena' },
      { type: 'insert_blocks', anchor_block_id: 'end', position: 'after', content_markdown: 'End of scene.' },
    ]);

    expect(patched.appliedCount).toBe(3);
    expect(patched.document.children[0].type).toBe('heading');
    expect(patched.document.children[0].level).toBe(2);
    expect((patched.document.children[2].children[0] as any).text).toContain('Elena');
    expect((patched.document.children[4].children[0] as any).text).toBe('End of scene.');
  });

  it('supports surgical replace_selection and font_family/font_size formatting in format_blocks', () => {
    const snap = captureDocumentBlocks(editor, 1);
    let result: any;

    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      commands: [
        {
          type: 'replace_selection',
          block_id: 'b1',
          selected_text: 'burned manifest',
          replacement_text: 'charred ledger',
        },
        {
          type: 'format_blocks',
          block_ids: ['b0'],
          block_type: 'h1',
          alignment: 'center',
          font_family: 'Georgia',
          font_size: '18pt',
        },
      ],
      onResult: (res) => {
        result = res;
      },
    });

    expect(result.ok).toBe(true);
    expect(result.appliedCount).toBe(2);

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect($isHeadingNode(children[0])).toBe(true);
      const h1Text = (children[0] as any).getFirstChild();
      expect(h1Text.getStyle()).toContain('Georgia, serif');
      expect(h1Text.getStyle()).toContain('18pt');
      expect(children[1].getTextContent()).toBe('Mara stared at the charred ledger on the desk.');
    });

    // Clear entire document atomically and verify Undo All restores it cleanly
    let clearResult: any;
    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      commands: [{ type: 'clear_document' }],
      onResult: (res) => {
        clearResult = res;
      },
    });
    expect(clearResult.ok).toBe(true);
    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect(children).toHaveLength(1);
      expect(children[0].getTextContent()).toBe('');
    });

    editor.dispatchCommand(RESTORE_AI_SNAPSHOT_COMMAND, {
      canonical: clearResult.beforeCanonical,
    });
    editor.getEditorState().read(() => {
      expect($getRoot().getChildren()).toHaveLength(4);
      expect($getRoot().getChildren()[0].getTextContent()).toBe('The Harbor Incident');
    });
  });

  it('executes Phase 5 rich tool commands in live Lexical and CanonicalDocument with round-trip export fidelity', async () => {
    const snap = captureDocumentBlocks(editor, 1);
    let result: any;

    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: snap.blocks,
      commands: [
        {
          type: 'insert_table',
          anchor_block_id: 'b0',
          position: 'after',
          headers: ['Item', 'Status'],
          rows: [['Auth', 'Ready']],
          alignments: ['left', 'center'],
        },
        {
          type: 'manage_bookmark',
          action: 'add',
          block_id: 'b0',
          bookmark_id: 'sec-harbor',
          label: 'Harbor Section',
        },
        {
          type: 'insert_link',
          block_id: 'b1',
          target_text: 'burned manifest',
          url: '#sec-harbor',
        },
        {
          type: 'insert_special_block',
          anchor_block_id: 'end',
          position: 'after',
          kind: 'callout',
          callout_type: 'warning',
          content_markdown: 'Check anchor integrity.',
        },
        {
          type: 'insert_special_block',
          anchor_block_id: 'end',
          position: 'after',
          kind: 'page_break',
        },
        {
          type: 'insert_special_block',
          anchor_block_id: 'end',
          position: 'after',
          kind: 'table_of_contents',
        },
        {
          type: 'insert_special_block',
          block_id: 'b1',
          kind: 'footnote',
          footnote_id: 'fn1',
          content_markdown: 'Recorded at Pier 9.',
        },
        {
          type: 'format_blocks',
          block_ids: ['b0'],
          block_type: 'h4',
          line_height: 1.5,
        },
        {
          type: 'format_inline',
          block_id: 'b1',
          target_text: 'Mara',
          marks: ['highlight', 'superscript'],
          text_color: '#dc2626',
          highlight_color: '#fef08a',
        },
      ],
      onResult: (res) => {
        result = res;
      },
    });

    expect(result.ok).toBe(true);
    expect(result.appliedCount).toBe(9);

    editor.getEditorState().read(() => {
      const children = $getRoot().getChildren();
      expect($isHeadingNode(children[0])).toBe(true);
      expect((children[0] as any).getTag()).toBe('h4');
      expect($isTableNode(children[1])).toBe(true);
      expect(children.some((n) => $isCalloutNode(n))).toBe(true);
      expect(children.some((n) => $isPageBreakNode(n))).toBe(true);
      expect(children.some((n) => $isTableOfContentsNode(n))).toBe(true);
    });

    const postSnap = captureDocumentBlocks(editor, 2);
    expect(postSnap.bookmarks.some((b) => b.id === 'sec-harbor')).toBe(true);
    expect(postSnap.documentStyle.has_tables).toBe(true);

    // Now test update_table & bookmark rename on updated snapshot
    const tableBlock = postSnap.blocks.find((b) => b.type === 'table');
    expect(tableBlock).toBeDefined();
    let tableUpdRes: any;
    editor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      blockSnapshot: postSnap.blocks,
      commands: [
        {
          type: 'update_table',
          block_id: tableBlock!.id,
          action: 'add_row',
          row_values: ['Billing', 'Pending'],
        },
        {
          type: 'update_table',
          block_id: tableBlock!.id,
          action: 'set_cell',
          row_index: 1,
          col_index: 1,
          cell_value: 'Verified',
        },
        {
          type: 'manage_bookmark',
          action: 'rename',
          bookmark_id: 'sec-harbor',
          new_bookmark_id: 'sec-harbor-v2',
          label: 'Harbor V2',
        },
      ],
      onResult: (res) => {
        tableUpdRes = res;
      },
    });
    expect(tableUpdRes.ok).toBe(true);
    expect(tableUpdRes.appliedCount).toBe(3);

    const updatedSnap = captureDocumentBlocks(editor, 3);
    expect(updatedSnap.bookmarks.some((b) => b.id === 'sec-harbor-v2')).toBe(true);
    expect(updatedSnap.blocks.find((b) => b.type === 'table')?.markdown).toContain('Verified');
    expect(updatedSnap.blocks.find((b) => b.type === 'table')?.markdown).toContain('Billing');

    // Canonical patch applier (used in Review-First & edit_other_file) + MD/DOCX export
    const initialCanonical = lexicalToCanonical(editor);
    const patched = await applyOperationsToCanonical(initialCanonical, [
      {
        type: 'insert_blocks',
        anchor_block_id: 'end',
        position: 'after',
        content_markdown: '- [ ] Finalize dispatch',
      },
    ]);
    const listIdx = patched.document.children.findIndex((n) => n.type === 'list');
    expect(listIdx).toBeGreaterThanOrEqual(0);
    const toggled = await applyOperationsToCanonical(patched.document, [
      {
        type: 'toggle_checklist_item',
        block_id: `b${listIdx}`,
        item_index: 0,
        checked: true,
      },
    ]);
    expect(toggled.appliedCount).toBe(1);

    const mdOut = String(await new MarkdownFormatAdapter().export(toggled.document));
    expect(mdOut).toContain('sec-harbor-v2');
    expect(mdOut).toContain('| Item | Status |');
    expect(mdOut).toContain('> [!WARNING]');
    expect(mdOut).toContain('<!-- pagebreak -->');
    expect(mdOut).toContain('- [x] Finalize dispatch');

    const docxOut = await new DocxFormatAdapter().export(toggled.document);
    expect(docxOut).toBeInstanceOf(Uint8Array);
    expect(docxOut.byteLength).toBeGreaterThan(500);
  });
});
