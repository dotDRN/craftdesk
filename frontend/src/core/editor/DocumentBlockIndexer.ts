import {
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
} from 'lexical';
import type { LexicalEditor, LexicalNode } from 'lexical';
import { $isHeadingNode, $isQuoteNode } from '@lexical/rich-text';
import { $isListNode, $isListItemNode } from '@lexical/list';
import { $isCodeNode } from '@lexical/code';
import { $isLinkNode, $isAutoLinkNode } from '@lexical/link';
import { $isHorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode';
import {
  $isTableNode,
  $isTableRowNode,
  $isTableCellNode,
} from '@lexical/table';
import { $isCalloutNode } from '../../components/editor/nodes/CalloutNode';
import { $isPageBreakNode } from '../../components/editor/nodes/PageBreakNode';
import { $isImageNode } from '../../components/editor/nodes/ImageNode';
import { $isBookmarkNode } from '../../components/editor/nodes/BookmarkNode';
import { $isFootnoteRefNode } from '../../components/editor/nodes/FootnoteRefNode';
import { $isTableOfContentsNode } from '../../components/editor/nodes/TableOfContentsNode';
import type {
  DocumentBlocksSnapshot,
  DocumentOutlineEntry,
  DocumentStyleProfile,
  IndexedBlock,
  IndexedBookmark,
} from './aiEditorOperationTypes';

/**
 * Deterministic 32-bit FNV-1a hash as 8-char hex string for stale-block detection.
 */
export function hashBlockText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function serializeInlineNodeToMarkdown(node: LexicalNode): string {
  if ($isBookmarkNode(node)) {
    const id = node.getBookmarkId();
    const label = node.getLabel();
    return `<a id="${id}" data-bookmark="${label}"></a>`;
  }
  if ($isFootnoteRefNode(node)) {
    return `[^${node.getFootnoteId()}]`;
  }
  if ($isLinkNode(node) || $isAutoLinkNode(node)) {
    const inner = node.getChildren().map(serializeInlineNodeToMarkdown).join('');
    return `[${inner}](${node.getURL()})`;
  }
  if ($isTextNode(node)) {
    const text = node.getTextContent();
    if (!text) return '';
    const match = text.match(/^(\s*)(.*?)(\s*)$/s);
    if (!match) return text;
    const [, leading, core, trailing] = match;
    if (!core) return text;

    let formatted = core;
    if (node.hasFormat('code')) formatted = `\`${formatted}\``;
    if (node.hasFormat('strikethrough')) formatted = `~~${formatted}~~`;
    if (node.hasFormat('italic')) formatted = `*${formatted}*`;
    if (node.hasFormat('bold')) formatted = `**${formatted}**`;
    if (node.hasFormat('underline')) formatted = `<u>${formatted}</u>`;
    if (node.hasFormat('subscript')) formatted = `<sub>${formatted}</sub>`;
    if (node.hasFormat('superscript')) formatted = `<sup>${formatted}</sup>`;
    if (node.hasFormat('highlight')) formatted = `<mark>${formatted}</mark>`;
    return `${leading}${formatted}${trailing}`;
  }
  if ($isElementNode(node)) {
    return node.getChildren().map(serializeInlineNodeToMarkdown).join('');
  }
  return node.getTextContent();
}

function collectBookmarksInNode(
  node: LexicalNode,
  blockId: string,
  out: IndexedBookmark[],
): void {
  if ($isBookmarkNode(node)) {
    out.push({
      id: node.getBookmarkId(),
      label: node.getLabel(),
      block_id: blockId,
    });
    return;
  }
  if ($isElementNode(node)) {
    for (const child of node.getChildren()) {
      collectBookmarksInNode(child, blockId, out);
    }
  }
}

function serializeTopLevelBlock(node: LexicalNode): {
  type: IndexedBlock['type'];
  level?: number;
  listType?: 'bullet' | 'number' | 'check';
  text: string;
  markdown: string;
} {
  if ($isHorizontalRuleNode(node)) {
    return { type: 'hr', text: '---', markdown: '---' };
  }
  if ($isPageBreakNode(node)) {
    return { type: 'pagebreak', text: '[Page Break]', markdown: '<!-- pagebreak -->' };
  }
  if ($isTableOfContentsNode(node)) {
    return { type: 'toc', text: '[Table of Contents]', markdown: '<!-- toc -->' };
  }
  if ($isImageNode(node)) {
    const alt = node.getAlt();
    const src = node.getSrc();
    return { type: 'image', text: alt || src, markdown: `![${alt}](${src})` };
  }
  if ($isCalloutNode(node)) {
    const tag = node.getCalloutType().toUpperCase();
    const text = node.getTextContent();
    const mdLines = node
      .getChildren()
      .map((c) =>
        $isElementNode(c)
          ? c.getChildren().map(serializeInlineNodeToMarkdown).join('')
          : c.getTextContent(),
      )
      .map((l) => `> ${l}`);
    return {
      type: 'callout',
      text,
      markdown: [`> [!${tag}]`, ...mdLines].join('\n'),
    };
  }
  if ($isTableNode(node)) {
    const rowNodes = node.getChildren().filter($isTableRowNode);
    if (rowNodes.length === 0) {
      return { type: 'table', text: '', markdown: '' };
    }
    const rowLines: string[] = [];
    const plainLines: string[] = [];
    let colCount = 0;

    rowNodes.forEach((row) => {
      const cells = row.getChildren().filter($isTableCellNode);
      colCount = Math.max(colCount, cells.length);
      const cellMd = cells.map((cell) =>
        cell
          .getChildren()
          .map((inner) =>
            $isElementNode(inner)
              ? inner.getChildren().map(serializeInlineNodeToMarkdown).join('')
              : inner.getTextContent(),
          )
          .join(' ')
          .replace(/\|/g, '\\|'),
      );
      const cellPlain = cells.map((c) => c.getTextContent().trim());
      rowLines.push(`| ${cellMd.join(' | ')} |`);
      plainLines.push(cellPlain.join(' | '));
    });

    const sep = `| ${Array(Math.max(1, colCount)).fill('---').join(' | ')} |`;
    const mdOut = [rowLines[0], sep, ...rowLines.slice(1)].join('\n');
    return {
      type: 'table',
      text: plainLines.join('\n'),
      markdown: mdOut,
    };
  }

  const text = node.getTextContent();

  if ($isHeadingNode(node)) {
    const level = parseInt(node.getTag().substring(1), 10) || 1;
    const inlineMd = $isElementNode(node)
      ? node.getChildren().map(serializeInlineNodeToMarkdown).join('')
      : text;
    return {
      type: 'heading',
      level,
      text,
      markdown: `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${inlineMd}`,
    };
  }

  if ($isQuoteNode(node)) {
    const inlineMd = $isElementNode(node)
      ? node.getChildren().map(serializeInlineNodeToMarkdown).join('')
      : text;
    return {
      type: 'quote',
      text,
      markdown: `> ${inlineMd}`,
    };
  }

  if ($isCodeNode(node)) {
    const lang = typeof node.getLanguage === 'function' ? node.getLanguage() || '' : '';
    return {
      type: 'codeblock',
      text,
      markdown: `\`\`\`${lang}\n${text}\n\`\`\``,
    };
  }

  if ($isListNode(node)) {
    const rawListType = node.getListType();
    const listType: 'bullet' | 'number' | 'check' =
      rawListType === 'number' ? 'number' : rawListType === 'check' ? 'check' : 'bullet';
    const items = $isElementNode(node) ? node.getChildren() : [];
    const lines = items.map((item, idx) => {
      const prefix =
        listType === 'number'
          ? `${idx + 1}.`
          : listType === 'check'
            ? $isListItemNode(item) && item.getChecked()
              ? '- [x]'
              : '- [ ]'
            : '-';
      const content = $isListItemNode(item)
        ? item.getChildren().map(serializeInlineNodeToMarkdown).join('')
        : item.getTextContent();
      return `${prefix} ${content}`;
    });
    return {
      type: 'list',
      listType,
      text: lines.join('\n'),
      markdown: lines.join('\n'),
    };
  }

  const inlineMd = $isElementNode(node)
    ? node.getChildren().map(serializeInlineNodeToMarkdown).join('')
    : text;

  return {
    type: 'paragraph',
    text,
    markdown: inlineMd,
  };
}

export function buildDocumentOutline(blocks: IndexedBlock[]): DocumentOutlineEntry[] {
  const outline: DocumentOutlineEntry[] = [];
  for (const blk of blocks) {
    if (
      blk.type === 'heading' ||
      blk.type === 'table' ||
      blk.index === 0 ||
      blk.index === blocks.length - 1
    ) {
      outline.push({
        block_id: blk.id,
        type: blk.type === 'heading' ? `h${blk.level || 1}` : blk.type,
        level: blk.level,
        preview: blk.text.trim().slice(0, 100) || '(empty)',
      });
    }
  }
  return outline;
}

function collectStyleCounts(
  node: LexicalNode,
  fontFamilyCounts: Map<string, number>,
  fontSizeCounts: Map<string, number>,
): void {
  if ($isTextNode(node)) {
    const rawStyle = typeof node.getStyle === 'function' ? node.getStyle() : '';
    if (rawStyle) {
      for (const decl of rawStyle.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (!val) continue;
        if (prop === 'font-family') {
          fontFamilyCounts.set(val, (fontFamilyCounts.get(val) || 0) + 1);
        } else if (prop === 'font-size') {
          fontSizeCounts.set(val, (fontSizeCounts.get(val) || 0) + 1);
        }
      }
    }
    return;
  }
  if ($isElementNode(node)) {
    for (const child of node.getChildren()) {
      collectStyleCounts(child, fontFamilyCounts, fontSizeCounts);
    }
  }
}

function topCountKey(counts: Map<string, number>): string | undefined {
  let bestKey: string | undefined;
  let bestVal = 0;
  for (const [k, v] of counts.entries()) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey;
}

/**
 * Captures all top-level Lexical blocks with stable turn IDs (`b0..bN`),
 * Lexical node keys, Markdown representations, content hashes, bookmarks, and spatial/style state.
 */
export function captureDocumentBlocks(
  editor: LexicalEditor | null | undefined,
  bufferVersion = 1,
): DocumentBlocksSnapshot {
  const emptyStyle: DocumentStyleProfile = {
    word_count: 0,
    paragraph_count: 0,
    has_headings: false,
    heading_levels: [],
    has_lists: false,
  };

  if (!editor || typeof editor.getEditorState !== 'function') {
    return {
      blocks: [],
      outline: [],
      bookmarks: [],
      bufferVersion,
      totalChars: 0,
      estimatedTokens: 0,
      selectedBlockIds: [],
      isEmptyDocument: true,
      documentStyle: emptyStyle,
    };
  }

  let blocks: IndexedBlock[] = [];
  const bookmarks: IndexedBookmark[] = [];
  let totalChars = 0;
  let focusBlockIndex: number | undefined;
  let selectedBlockIds: string[] = [];
  const fontFamilyCounts = new Map<string, number>();
  const fontSizeCounts = new Map<string, number>();

  try {
    editor.getEditorState().read(() => {
      const root = $getRoot();
      const children = root.getChildren();

      const selection = $getSelection();
      let focusTopKey: string | null = null;
      let selLo = -1;
      let selHi = -1;

      if ($isRangeSelection(selection)) {
        const anchorTop = selection.anchor.getNode().getTopLevelElement();
        const focusTop = selection.focus.getNode().getTopLevelElement();
        if (focusTop) focusTopKey = focusTop.getKey();
        else if (anchorTop) focusTopKey = anchorTop.getKey();

        if (!selection.isCollapsed() && anchorTop && focusTop) {
          const aIdx = children.indexOf(anchorTop);
          const fIdx = children.indexOf(focusTop);
          if (aIdx !== -1 && fIdx !== -1) {
            selLo = Math.min(aIdx, fIdx);
            selHi = Math.max(aIdx, fIdx);
          }
        }
      }

      blocks = children.map((child, idx) => {
        const key = child.getKey();
        const bid = `b${idx}`;
        if (focusTopKey && key === focusTopKey) {
          focusBlockIndex = idx;
        }
        if (selLo !== -1 && idx >= selLo && idx <= selHi) {
          selectedBlockIds.push(bid);
        }
        collectStyleCounts(child, fontFamilyCounts, fontSizeCounts);
        collectBookmarksInNode(child, bid, bookmarks);
        const serialized = serializeTopLevelBlock(child);
        totalChars += serialized.markdown.length;
        return {
          id: bid,
          lexicalKey: key,
          index: idx,
          type: serialized.type,
          level: serialized.level,
          listType: serialized.listType,
          text: serialized.text,
          markdown: serialized.markdown,
          contentHash: hashBlockText(serialized.text),
        };
      });
    });
  } catch {
    return {
      blocks: [],
      outline: [],
      bookmarks: [],
      bufferVersion,
      totalChars: 0,
      estimatedTokens: 0,
      selectedBlockIds: [],
      isEmptyDocument: true,
      documentStyle: emptyStyle,
    };
  }

  let wordCount = 0;
  let paragraphCount = 0;
  let hasHeadings = false;
  let hasLists = false;
  let hasTables = false;
  let hasChecklists = false;
  const headingLevelSet = new Set<number>();

  for (const blk of blocks) {
    const trimmed = blk.text.trim();
    if (trimmed) {
      wordCount += trimmed.split(/\s+/).length;
    }
    if (blk.type === 'paragraph') paragraphCount += 1;
    if (blk.type === 'heading') {
      hasHeadings = true;
      if (blk.level) headingLevelSet.add(blk.level);
    }
    if (blk.type === 'list') {
      hasLists = true;
      if (blk.listType === 'check') hasChecklists = true;
    }
    if (blk.type === 'table') hasTables = true;
  }

  const isEmptyDocument =
    blocks.length === 0 ||
    (blocks.length === 1 &&
      blocks[0].type === 'paragraph' &&
      blocks[0].text.trim().length === 0 &&
      bookmarks.length === 0);

  const documentStyle: DocumentStyleProfile = {
    word_count: wordCount,
    paragraph_count: paragraphCount,
    has_headings: hasHeadings,
    heading_levels: Array.from(headingLevelSet).sort((a, b) => a - b),
    has_lists: hasLists,
    ...(hasTables ? { has_tables: true } : {}),
    ...(hasChecklists ? { has_checklists: true } : {}),
    ...(bookmarks.length > 0 ? { bookmark_ids: bookmarks.map((b) => b.id) } : {}),
    ...(topCountKey(fontFamilyCounts)
      ? { dominant_font_family: topCountKey(fontFamilyCounts) }
      : {}),
    ...(topCountKey(fontSizeCounts)
      ? { dominant_font_size: topCountKey(fontSizeCounts) }
      : {}),
  };

  return {
    blocks,
    outline: buildDocumentOutline(blocks),
    bookmarks,
    bufferVersion,
    totalChars,
    estimatedTokens: Math.ceil(totalChars / 4),
    focusBlockIndex,
    cursorBlockId: focusBlockIndex !== undefined ? `b${focusBlockIndex}` : undefined,
    selectedBlockIds,
    isEmptyDocument,
    documentStyle,
  };
}

/**
 * Produces compact LLM-ready block payloads (omitting internal `lexicalKey`s).
 * For large documents exceeding `maxTokens`, sends a focus window around the cursor
 * while keeping the full heading outline separately.
 */
export function selectBlocksForPrompt(
  snapshot: DocumentBlocksSnapshot,
  maxTokens = 4000,
): {
  blocksPayload: Array<{
    id: string;
    type: string;
    level?: number;
    list_type?: string;
    markdown: string;
  }>;
  outlinePayload: DocumentOutlineEntry[];
  truncated: boolean;
} {
  const formatItem = (b: IndexedBlock) => ({
    id: b.id,
    type: b.type === 'heading' ? `h${b.level || 1}` : b.type,
    ...(b.level ? { level: b.level } : {}),
    ...(b.listType ? { list_type: b.listType } : {}),
    markdown: b.markdown,
  });

  if (snapshot.estimatedTokens <= maxTokens) {
    return {
      blocksPayload: snapshot.blocks.map(formatItem),
      outlinePayload: snapshot.outline,
      truncated: false,
    };
  }

  const maxChars = maxTokens * 4;
  const focusIdx = snapshot.focusBlockIndex ?? 0;
  const selectedIndices = new Set<number>();
  let usedChars = 0;

  const seedOrder: number[] = [];
  for (let i = 0; i < Math.min(3, snapshot.blocks.length); i++) {
    seedOrder.push(i);
  }
  let offset = 0;
  while (
    focusIdx - offset >= 0 ||
    focusIdx + offset < snapshot.blocks.length
  ) {
    if (focusIdx - offset >= 0) seedOrder.push(focusIdx - offset);
    if (offset > 0 && focusIdx + offset < snapshot.blocks.length) {
      seedOrder.push(focusIdx + offset);
    }
    offset++;
  }

  for (const idx of seedOrder) {
    if (selectedIndices.has(idx)) continue;
    const len = snapshot.blocks[idx].markdown.length + 20;
    if (usedChars + len > maxChars && selectedIndices.size > 0) break;
    selectedIndices.add(idx);
    usedChars += len;
  }

  const ordered = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => formatItem(snapshot.blocks[idx]));

  return {
    blocksPayload: ordered,
    outlinePayload: snapshot.outline,
    truncated: ordered.length < snapshot.blocks.length,
  };
}
