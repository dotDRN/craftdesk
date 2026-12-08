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
});
