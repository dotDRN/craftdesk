import { describe, it, expect } from 'vitest';
import {
  createEditor,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
} from 'lexical';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode, $createListNode, $createListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { TableNode, TableRowNode, TableCellNode, $createTableNode, $createTableRowNode, $createTableCellNode, TableCellHeaderStates } from '@lexical/table';
import { HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode';
import { CalloutNode, $createCalloutNode } from '../../../components/editor/nodes/CalloutNode';
import { PageBreakNode } from '../../../components/editor/nodes/PageBreakNode';
import { BookmarkNode, $createBookmarkNode } from '../../../components/editor/nodes/BookmarkNode';
import { FootnoteRefNode } from '../../../components/editor/nodes/FootnoteRefNode';
import { TableOfContentsNode } from '../../../components/editor/nodes/TableOfContentsNode';
import { ImageNode } from '../../../components/editor/nodes/ImageNode';
import {
  captureDocumentBlocks,
  selectBlocksForPrompt,
  hashBlockText,
} from '../DocumentBlockIndexer';

function createRichTestEditor() {
  return createEditor({
    namespace: 'BlockIndexerTest',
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
}

describe('DocumentBlockIndexer', () => {
  it('captures indexed blocks with b0..bN IDs, markdown serialization, and content hashes', () => {
    const editor = createRichTestEditor();
    editor.update(
      () => {
        const root = $getRoot();
        root.clear();

        const h1 = $createHeadingNode('h1');
        h1.append($createTextNode('Chapter One'));

        const p = $createParagraphNode();
        const plain = $createTextNode('Mara walked into ');
        const bold = $createTextNode('the harbor');
        bold.toggleFormat('bold');
        p.append(plain, bold);

        const q = $createQuoteNode();
        q.append($createTextNode('Never look back.'));

        const list = $createListNode('bullet');
        const li1 = $createListItemNode();
        li1.append($createTextNode('Brass key'));
        const li2 = $createListItemNode();
        li2.append($createTextNode('Burned manifest'));
        list.append(li1, li2);

        root.append(h1, p, q, list);
      },
      { discrete: true },
    );

    const snapshot = captureDocumentBlocks(editor, 3);
    expect(snapshot.bufferVersion).toBe(3);
    expect(snapshot.blocks).toHaveLength(4);

    expect(snapshot.blocks[0].id).toBe('b0');
    expect(snapshot.blocks[0].type).toBe('heading');
    expect(snapshot.blocks[0].level).toBe(1);
    expect(snapshot.blocks[0].markdown).toBe('# Chapter One');
    expect(snapshot.blocks[0].contentHash).toBe(hashBlockText('Chapter One'));

    expect(snapshot.blocks[1].id).toBe('b1');
    expect(snapshot.blocks[1].markdown).toBe('Mara walked into **the harbor**');

    expect(snapshot.blocks[2].id).toBe('b2');
    expect(snapshot.blocks[2].markdown).toBe('> Never look back.');

    expect(snapshot.blocks[3].id).toBe('b3');
    expect(snapshot.blocks[3].type).toBe('list');
    expect(snapshot.blocks[3].markdown).toBe('- Brass key\n- Burned manifest');

    expect(snapshot.outline.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.outline[0].block_id).toBe('b0');
    expect(snapshot.isEmptyDocument).toBe(false);
    expect(snapshot.documentStyle.has_headings).toBe(true);
    expect(snapshot.documentStyle.heading_levels).toEqual([1]);
    expect(snapshot.documentStyle.has_lists).toBe(true);
    expect(snapshot.documentStyle.word_count).toBeGreaterThan(5);
  });

  it('captures dominant font style and detects empty documents', () => {
    const emptyEditor = createRichTestEditor();
    emptyEditor.update(
      () => {
        const root = $getRoot();
        root.clear();
        root.append($createParagraphNode());
      },
      { discrete: true },
    );
    const emptySnap = captureDocumentBlocks(emptyEditor, 1);
    expect(emptySnap.isEmptyDocument).toBe(true);
    expect(emptySnap.selectedBlockIds).toEqual([]);

    const styledEditor = createRichTestEditor();
    styledEditor.update(
      () => {
        const root = $getRoot();
        root.clear();
        const p = $createParagraphNode();
        const t = $createTextNode('Styled copy here');
        t.setStyle('font-family: Georgia, serif; font-size: 14pt;');
        p.append(t);
        root.append(p);
      },
      { discrete: true },
    );
    const styledSnap = captureDocumentBlocks(styledEditor, 1);
    expect(styledSnap.isEmptyDocument).toBe(false);
    expect(styledSnap.documentStyle.dominant_font_family).toBe('Georgia, serif');
    expect(styledSnap.documentStyle.dominant_font_size).toBe('14pt');
  });

  it('truncates large documents to outline + focus window when exceeding maxTokens', () => {
    const editor = createRichTestEditor();
    editor.update(
      () => {
        const root = $getRoot();
        root.clear();
        const h1 = $createHeadingNode('h1');
        h1.append($createTextNode('Opening'));
        root.append(h1);

        for (let i = 0; i < 30; i++) {
          const p = $createParagraphNode();
          p.append($createTextNode(`Paragraph ${i}: ` + 'lorem ipsum '.repeat(25)));
          root.append(p);
        }
      },
      { discrete: true },
    );

    const snapshot = captureDocumentBlocks(editor, 1);
    const selected = selectBlocksForPrompt({ ...snapshot, focusBlockIndex: 15 }, 400);
    expect(selected.truncated).toBe(true);
    expect(selected.blocksPayload.length).toBeLessThan(snapshot.blocks.length);
    expect(selected.blocksPayload.some((b) => b.id === 'b0')).toBe(true);
    expect(selected.blocksPayload.some((b) => b.id === 'b15')).toBe(true);
    expect(selected.outlinePayload.length).toBeGreaterThanOrEqual(2);
  });

  it('indexes GFM tables, checklists, callouts, and bookmarks accurately', () => {
    const editor = createRichTestEditor();
    editor.update(
      () => {
        const root = $getRoot();
        root.clear();

        const h1 = $createHeadingNode('h1');
        h1.append($createTextNode('Overview'), $createBookmarkNode({ id: 'sec-overview', label: 'Overview' }));

        const table = $createTableNode();
        const r0 = $createTableRowNode();
        const c00 = $createTableCellNode(TableCellHeaderStates.ROW);
        c00.append($createParagraphNode().append($createTextNode('Col A')));
        const c01 = $createTableCellNode(TableCellHeaderStates.ROW);
        c01.append($createParagraphNode().append($createTextNode('Col B')));
        r0.append(c00, c01);
        const r1 = $createTableRowNode();
        const c10 = $createTableCellNode(TableCellHeaderStates.NO_STATUS);
        c10.append($createParagraphNode().append($createTextNode('Val 1')));
        const c11 = $createTableCellNode(TableCellHeaderStates.NO_STATUS);
        c11.append($createParagraphNode().append($createTextNode('Val 2')));
        r1.append(c10, c11);
        table.append(r0, r1);

        const checklist = $createListNode('check');
        const li1 = $createListItemNode(true);
        li1.append($createTextNode('Done task'));
        const li2 = $createListItemNode(false);
        li2.append($createTextNode('Open task'));
        checklist.append(li1, li2);

        const callout = $createCalloutNode('tip');
        callout.append($createParagraphNode().append($createTextNode('Pro tip here.')));

        root.append(h1, table, checklist, callout);
      },
      { discrete: true },
    );

    const snapshot = captureDocumentBlocks(editor, 4);
    expect(snapshot.bookmarks).toEqual([{ id: 'sec-overview', label: 'Overview', block_id: 'b0' }]);
    expect(snapshot.documentStyle.has_tables).toBe(true);
    expect(snapshot.documentStyle.has_checklists).toBe(true);
    expect(snapshot.documentStyle.bookmark_ids).toEqual(['sec-overview']);
    expect(snapshot.blocks[1].type).toBe('table');
    expect(snapshot.blocks[1].markdown).toContain('| Col A | Col B |');
    expect(snapshot.blocks[2].listType).toBe('check');
    expect(snapshot.blocks[2].markdown).toContain('- [x] Done task');
    expect(snapshot.blocks[2].markdown).toContain('- [ ] Open task');
    expect(snapshot.blocks[3].type).toBe('callout');
    expect(snapshot.blocks[3].markdown).toContain('> [!TIP]');
  });
});
