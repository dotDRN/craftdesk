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
  $createTextNode,
  $insertNodes,
} from 'lexical';
import type { LexicalCommand, LexicalEditor, TextNode } from 'lexical';
import {
  editorSupportsRichBlocks,
  markdownToLexicalBlocks,
} from '../../../features/editor/markdownToLexicalBlocks';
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

  const supportsRichBlocks = editorSupportsRichBlocks(editor);
  const blocks = markdownToLexicalBlocks(normalized, supportsRichBlocks);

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
