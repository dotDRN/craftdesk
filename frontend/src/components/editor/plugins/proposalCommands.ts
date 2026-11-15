import {
  createCommand,
  $getSelection,
  $isRangeSelection,
  $createRangeSelection,
  $setSelection,
  $getNodeByKey,
  $isTextNode,
  $isElementNode,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  $insertNodes,
} from 'lexical';
import type { LexicalCommand, LexicalEditor, LexicalNode, TextNode, ElementNode } from 'lexical';
import { HeadingNode, QuoteNode, $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import type { HeadingTagType } from '@lexical/rich-text';
import { ListNode, ListItemNode, $createListNode, $createListItemNode } from '@lexical/list';
import { CodeNode, $createCodeNode } from '@lexical/code';
import { lexer } from 'marked';
import type { Token, Tokens } from 'marked';
import type { SelectionSnapshot } from '../../../types/selection';

export interface ApplyProposalPayload {
  snapshot: SelectionSnapshot;
  proposedText: string;
}

export const APPLY_PROPOSAL_COMMAND: LexicalCommand<ApplyProposalPayload> =
  createCommand('APPLY_PROPOSAL_COMMAND');

/**
 * Attempts to restore Lexical selection over the snapshot's originalText range.
 * Checks current selection, nodeKeys/offsets, and falls back to text search.
 */
export function restoreSnapshotSelection(snapshot: SelectionSnapshot): boolean {
  const currentSel = $getSelection();

  // 0. Insertion-only snapshot (e.g., "Insert as Proposal" from Chat when no range was selected)
  if (!snapshot.originalText) {
    if (snapshot.anchorKey && snapshot.focusKey) {
      const anchorNode = $getNodeByKey(snapshot.anchorKey);
      const focusNode = $getNodeByKey(snapshot.focusKey);
      if (anchorNode && focusNode && $isTextNode(anchorNode) && $isTextNode(focusNode)) {
        const range = $createRangeSelection();
        const offset = Math.min(snapshot.anchorOffset ?? 0, anchorNode.getTextContentSize());
        range.setTextNodeRange(anchorNode, offset, focusNode, offset);
        $setSelection(range);
        return true;
      }
    }
    if ($isRangeSelection(currentSel)) {
      return true;
    }
    $getRoot().selectEnd();
    return true;
  }

  // 1. Current selection already targets the original text
  if (
    $isRangeSelection(currentSel) &&
    currentSel.getTextContent() === snapshot.originalText
  ) {
    return true;
  }

  // 2. Exact anchor/focus key lookup
  if (snapshot.anchorKey && snapshot.focusKey) {
    const anchorNode = $getNodeByKey(snapshot.anchorKey);
    const focusNode = $getNodeByKey(snapshot.focusKey);
    if (anchorNode && focusNode && $isTextNode(anchorNode) && $isTextNode(focusNode)) {
      const range = $createRangeSelection();
      range.setTextNodeRange(
        anchorNode,
        snapshot.anchorOffset ?? 0,
        focusNode,
        snapshot.focusOffset ?? focusNode.getTextContentSize(),
      );
      if (range.getTextContent() === snapshot.originalText) {
        $setSelection(range);
        return true;
      }
    }
  }

  // 3. Single node key lookup
  if (snapshot.nodeKeys && snapshot.nodeKeys.length === 1) {
    const node = $getNodeByKey(snapshot.nodeKeys[0]);
    if (node && $isTextNode(node)) {
      const content = node.getTextContent();
      const idx = content.indexOf(snapshot.originalText);
      if (idx !== -1) {
        const range = $createRangeSelection();
        range.setTextNodeRange(node, idx, node, idx + snapshot.originalText.length);
        $setSelection(range);
        return true;
      }
    }
  }

  // 4. Multi-node key lookup
  if (snapshot.nodeKeys && snapshot.nodeKeys.length > 1) {
    const firstNode = $getNodeByKey(snapshot.nodeKeys[0]);
    const lastNode = $getNodeByKey(snapshot.nodeKeys[snapshot.nodeKeys.length - 1]);
    if (firstNode && lastNode && $isTextNode(firstNode) && $isTextNode(lastNode)) {
      const range = $createRangeSelection();
      range.setTextNodeRange(firstNode, 0, lastNode, lastNode.getTextContentSize());
      if (range.getTextContent().includes(snapshot.originalText)) {
        $setSelection(range);
        return true;
      }
    }
  }

  // 5. Fallback: search across all text nodes in the root
  const root = $getRoot();
  const textNodes = root.getAllTextNodes();

  for (const node of textNodes) {
    const content = node.getTextContent();
    const idx = content.indexOf(snapshot.originalText);
    if (idx !== -1) {
      const range = $createRangeSelection();
      range.setTextNodeRange(node, idx, node, idx + snapshot.originalText.length);
      $setSelection(range);
      return true;
    }
  }

  // Multi-node spanning search
  let cumulative = '';
  const nodeEntries: { node: TextNode; start: number; end: number }[] = [];
  for (const node of textNodes) {
    const start = cumulative.length;
    cumulative += node.getTextContent();
    nodeEntries.push({ node, start, end: cumulative.length });
  }

  const matchIdx = cumulative.indexOf(snapshot.originalText);
  if (matchIdx !== -1) {
    const endIdx = matchIdx + snapshot.originalText.length;
    const startEntry = nodeEntries.find(
      (e) => matchIdx >= e.start && matchIdx < e.end,
    );
    const endEntry = nodeEntries.find(
      (e) => endIdx > e.start && endIdx <= e.end,
    );
    if (startEntry && endEntry) {
      const startOffset = matchIdx - startEntry.start;
      const endOffset = endIdx - endEntry.start;
      const range = $createRangeSelection();
      range.setTextNodeRange(startEntry.node, startOffset, endEntry.node, endOffset);
      $setSelection(range);
      return true;
    }
  }

  return false;
}

type InlineFormat = 'bold' | 'italic' | 'code' | 'strikethrough';

function createFormattedLexicalTextNodes(
  tokens: Token[] | undefined,
  formats: InlineFormat[] = [],
): TextNode[] {
  if (!tokens || tokens.length === 0) return [];
  const result: TextNode[] = [];

  for (const token of tokens) {
    if (token.type === 'strong') {
      const strongToken = token as Tokens.Strong;
      result.push(
        ...createFormattedLexicalTextNodes(strongToken.tokens, [...formats, 'bold']),
      );
    } else if (token.type === 'em') {
      const emToken = token as Tokens.Em;
      result.push(
        ...createFormattedLexicalTextNodes(emToken.tokens, [...formats, 'italic']),
      );
    } else if (token.type === 'codespan') {
      result.push(
        createStyledTextNode(token.text, [...formats, 'code']),
      );
    } else if (token.type === 'del') {
      const delToken = token as Tokens.Del;
      result.push(
        ...createFormattedLexicalTextNodes(delToken.tokens, [...formats, 'strikethrough']),
      );
    } else if (token.type === 'link') {
      const linkToken = token as Tokens.Link;
      if (linkToken.tokens && linkToken.tokens.length > 0) {
        result.push(...createFormattedLexicalTextNodes(linkToken.tokens, formats));
      } else {
        result.push(createStyledTextNode(linkToken.text, formats));
      }
    } else if (token.type === 'br') {
      result.push(createStyledTextNode('\n', formats));
    } else if (token.type === 'text') {
      const textToken = token as Tokens.Text;
      if (textToken.tokens && textToken.tokens.length > 0) {
        result.push(...createFormattedLexicalTextNodes(textToken.tokens, formats));
      } else {
        result.push(createStyledTextNode(textToken.text, formats));
      }
    } else if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
      result.push(createStyledTextNode((token as { text: string }).text, formats));
    }
  }

  return result;
}

function createStyledTextNode(text: string, formats: InlineFormat[]): TextNode {
  const node = $createTextNode(text);
  const seen = new Set<InlineFormat>();
  for (const fmt of formats) {
    if (!seen.has(fmt)) {
      seen.add(fmt);
      node.toggleFormat(fmt);
    }
  }
  return node;
}

/**
 * Splits a multi-line text node list at newline boundaries so every line inside
 * a prose paragraph becomes a clean standalone Lexical ParagraphNode (avoiding
 * monolithic single-block overflow across paginated sheets and raw `\n` in DOCX).
 */
function inlineNodesToParagraphs(textNodes: TextNode[]): ElementNode[] {
  const paragraphs: ElementNode[] = [];
  let current = $createParagraphNode();

  for (const tn of textNodes) {
    const rawText = tn.getTextContent();
    if (!rawText.includes('\n')) {
      current.append(tn);
      continue;
    }

    const formatFlags = tn.getFormat();
    const parts = rawText.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) {
        paragraphs.push(current);
        current = $createParagraphNode();
      }
      if (part.length > 0) {
        const segment = $createTextNode(part);
        if (formatFlags !== 0) {
          segment.setFormat(formatFlags);
        }
        current.append(segment);
      }
    });
  }

  paragraphs.push(current);
  return paragraphs.filter(
    (p, idx) => p.getTextContentSize() > 0 || paragraphs.length === 1 || idx === 0,
  );
}

/**
 * Inserts accepted AI proposal text into the active Lexical selection.
 * Single-line replacements stay inline via `$createTextNode`; multi-line or
 * structured Markdown responses expand into separate Lexical block nodes so
 * pagination and DOCX paragraph exports remain bounded within page geometry.
 */
export function insertProposalText(proposedText: string, editor?: LexicalEditor | null): void {
  const normalized = proposedText.replace(/\r\n/g, '\n');

  // Preserve exact inline replacement behavior for single-line text proposals
  if (!normalized.includes('\n')) {
    $insertNodes([$createTextNode(proposedText)]);
    return;
  }

  const selection = $getSelection();
  if ($isRangeSelection(selection) && !selection.isCollapsed()) {
    selection.removeText();
  }

  const supportsRichBlocks = Boolean(
    editor &&
      typeof editor.hasNodes === 'function' &&
      editor.hasNodes([HeadingNode, ListNode, ListItemNode, QuoteNode, CodeNode]),
  );

  const tokens = lexer(normalized);
  const blocks: LexicalNode[] = [];

  for (const token of tokens) {
    if (token.type === 'space') {
      continue;
    }

    if (token.type === 'heading') {
      const headingToken = token as Tokens.Heading;
      const inlineNodes = createFormattedLexicalTextNodes(headingToken.tokens);
      if (supportsRichBlocks) {
        const clampedDepth = Math.min(Math.max(headingToken.depth, 1), 6);
        const heading = $createHeadingNode(`h${clampedDepth}` as HeadingTagType);
        if (inlineNodes.length > 0) {
          heading.append(...inlineNodes);
        } else {
          heading.append($createTextNode(headingToken.text));
        }
        blocks.push(heading);
      } else {
        const p = $createParagraphNode();
        p.append($createTextNode(headingToken.text));
        blocks.push(p);
      }
      continue;
    }

    if (token.type === 'blockquote') {
      const quoteToken = token as Tokens.Blockquote;
      if (supportsRichBlocks) {
        const quote = $createQuoteNode();
        const nestedTokens = quoteToken.tokens || [];
        let appended = false;
        for (const nt of nestedTokens) {
          if ('tokens' in nt && Array.isArray((nt as { tokens?: Token[] }).tokens)) {
            const inlineNodes = createFormattedLexicalTextNodes((nt as { tokens: Token[] }).tokens);
            if (inlineNodes.length > 0) {
              quote.append(...inlineNodes);
              appended = true;
            }
          } else if ('text' in nt && typeof (nt as { text?: unknown }).text === 'string') {
            quote.append($createTextNode((nt as { text: string }).text));
            appended = true;
          }
        }
        if (!appended) {
          quote.append($createTextNode(quoteToken.text));
        }
        blocks.push(quote);
      } else {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(quoteToken.text)]));
      }
      continue;
    }

    if (token.type === 'code') {
      const codeToken = token as Tokens.Code;
      if (supportsRichBlocks) {
        const codeNode = $createCodeNode(codeToken.lang || undefined);
        codeNode.append($createTextNode(codeToken.text));
        blocks.push(codeNode);
      } else {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(codeToken.text)]));
      }
      continue;
    }

    if (token.type === 'list') {
      const listToken = token as Tokens.List;
      if (supportsRichBlocks) {
        const listNode = $createListNode(listToken.ordered ? 'number' : 'bullet');
        for (const item of listToken.items) {
          const listItem = $createListItemNode();
          const itemInlineTokens =
            item.tokens?.flatMap((t) =>
              'tokens' in t && Array.isArray((t as { tokens?: Token[] }).tokens)
                ? (t as { tokens: Token[] }).tokens
                : [t],
            ) || [];
          const inlineNodes = createFormattedLexicalTextNodes(itemInlineTokens);
          if (inlineNodes.length > 0) {
            listItem.append(...inlineNodes);
          } else {
            listItem.append($createTextNode(item.text));
          }
          listNode.append(listItem);
        }
        blocks.push(listNode);
      } else {
        for (const item of listToken.items) {
          const p = $createParagraphNode();
          p.append($createTextNode(`${listToken.ordered ? '• ' : '- '}${item.text}`));
          blocks.push(p);
        }
      }
      continue;
    }

    if (token.type === 'paragraph') {
      const paraToken = token as Tokens.Paragraph;
      const inlineNodes = createFormattedLexicalTextNodes(paraToken.tokens);
      if (inlineNodes.length > 0) {
        blocks.push(...inlineNodesToParagraphs(inlineNodes));
      } else if (paraToken.text) {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(paraToken.text)]));
      }
      continue;
    }

    if (token.type === 'hr') {
      const p = $createParagraphNode();
      p.append($createTextNode('---'));
      blocks.push(p);
      continue;
    }

    if ('text' in token && typeof (token as { text?: unknown }).text === 'string') {
      const textVal = (token as { text: string }).text;
      if (textVal.trim()) {
        blocks.push(...inlineNodesToParagraphs([$createTextNode(textVal)]));
      }
    }
  }

  if (blocks.length === 0) {
    blocks.push($createParagraphNode());
  }

  // If cursor sits inside an empty paragraph, replace it directly to avoid leaving a blank line above
  const postSel = $getSelection();
  if ($isRangeSelection(postSel) && postSel.isCollapsed()) {
    const anchorTop = postSel.anchor.getNode().getTopLevelElement();
    if (
      anchorTop &&
      $isElementNode(anchorTop) &&
      anchorTop.getType() === 'paragraph' &&
      anchorTop.getTextContentSize() === 0
    ) {
      let prev = blocks[0];
      anchorTop.replace(prev);
      for (let i = 1; i < blocks.length; i++) {
        prev.insertAfter(blocks[i]);
        prev = blocks[i];
      }
      if ($isElementNode(prev)) {
        prev.selectEnd();
      }
      return;
    }
  }

  $insertNodes(blocks);
}
