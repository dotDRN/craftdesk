import { $getSelection, $isRangeSelection, $getRoot } from 'lexical';

export interface SelectionSnapshot {
  id: string;
  originalText: string;
  nodeKeys: string[];
  startOffset: number;
  endOffset: number;
  contextBefore: string;
  contextAfter: string;
  bufferVersion: number;
  timestamp: number;
  anchorKey?: string;
  anchorOffset?: number;
  focusKey?: string;
  focusOffset?: number;
  documentPath?: string;
}

/**
 * Computes exact document character offsets for a Lexical range selection by walking text nodes
 * in document order, avoiding indexOf() collisions on repeated words/phrases.
 * Falls back to fullText.indexOf(selectedText) if text node traversal is unavailable (e.g. unit test mocks).
 */
export function computeSelectionCharOffsets(
  root: any,
  selection: any,
  fullText: string,
  selectedText: string,
): { startOffset: number; endOffset: number } {
  try {
    if (root && typeof root.getAllTextNodes === 'function' && selection?.anchor && selection?.focus) {
      const textNodes = root.getAllTextNodes();
      if (Array.isArray(textNodes) && textNodes.length > 0) {
        let cumulative = 0;
        let anchorAbs: number | null = null;
        let focusAbs: number | null = null;

        for (const iNode of textNodes) {
          const key = typeof iNode.getKey === 'function' ? iNode.getKey() : '';
          const text = typeof iNode.getTextContent === 'function' ? iNode.getTextContent() : '';
          if (key === selection.anchor.key) {
            anchorAbs = cumulative + Math.min(selection.anchor.offset ?? 0, text.length);
          }
          if (key === selection.focus.key) {
            focusAbs = cumulative + Math.min(selection.focus.offset ?? 0, text.length);
          }
          cumulative += text.length;
        }

        if (anchorAbs !== null && focusAbs !== null) {
          const start = Math.min(anchorAbs, focusAbs);
          const end = Math.max(anchorAbs, focusAbs, start + selectedText.length);
          return { startOffset: start, endOffset: end };
        }
      }
    }
  } catch {
    // Fallback to indexOf below
  }

  const idx = selectedText ? fullText.indexOf(selectedText) : -1;
  const startOffset = idx !== -1 ? idx : (selection?.anchor?.offset ?? 0);
  const endOffset = idx !== -1 ? idx + selectedText.length : (selection?.focus?.offset ?? startOffset + selectedText.length);
  return { startOffset, endOffset };
}

/**
 * Extracts preceding and succeeding context text up to maxContextLength characters
 * around a selection range, safely handling document boundaries.
 */
export function extractSurroundingContext(
  fullText: string,
  startIndex: number,
  endIndex: number,
  maxContextLength = 500,
): { contextBefore: string; contextAfter: string } {
  if (!fullText) {
    return { contextBefore: '', contextAfter: '' };
  }

  const safeStart = Math.max(0, Math.min(startIndex, fullText.length));
  const safeEnd = Math.max(safeStart, Math.min(endIndex, fullText.length));

  const contextBeforeStart = Math.max(0, safeStart - maxContextLength);
  const contextBefore = fullText.slice(contextBeforeStart, safeStart);

  const contextAfterEnd = Math.min(fullText.length, safeEnd + maxContextLength);
  const contextAfter = fullText.slice(safeEnd, contextAfterEnd);

  return { contextBefore, contextAfter };
}

/**
 * Captures an immutable snapshot from the active LexicalEditor's selection,
 * or returns a fallback cursor snapshot if collapsed or not focused.
 */
export function captureEditorSnapshot(
  editor: any,
  bufferVersion = 1,
  documentPath?: string,
): SelectionSnapshot {
  const snapshotId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (!editor || typeof editor.getEditorState !== 'function') {
    return {
      id: snapshotId,
      originalText: '',
      nodeKeys: [],
      startOffset: 0,
      endOffset: 0,
      contextBefore: '',
      contextAfter: '',
      bufferVersion,
      timestamp: Date.now(),
      documentPath,
    };
  }

  let snapshot: SelectionSnapshot | null = null;
  try {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        const selectedText = selection.getTextContent();
        const nodes = selection.getNodes();
        const nodeKeys = nodes.map((n) => n.getKey());
        const root = $getRoot();
        const fullText = root.getTextContent();
        const { startOffset, endOffset } = computeSelectionCharOffsets(
          root,
          selection,
          fullText,
          selectedText,
        );
        const { contextBefore, contextAfter } = selectedText
          ? extractSurroundingContext(fullText, startOffset, endOffset)
          : extractSurroundingContext(fullText, startOffset, startOffset);

        snapshot = {
          id: snapshotId,
          originalText: selectedText,
          nodeKeys,
          startOffset,
          endOffset,
          contextBefore,
          contextAfter,
          bufferVersion,
          timestamp: Date.now(),
          anchorKey: selection.anchor.key,
          anchorOffset: selection.anchor.offset,
          focusKey: selection.focus.key,
          focusOffset: selection.focus.offset,
          documentPath,
        };
      } else {
        snapshot = {
          id: snapshotId,
          originalText: '',
          nodeKeys: [],
          startOffset: 0,
          endOffset: 0,
          contextBefore: '',
          contextAfter: '',
          bufferVersion,
          timestamp: Date.now(),
          documentPath,
        };
      }
    });
  } catch {
    // Return empty fallback on any read failure
  }

  return (
    snapshot || {
      id: snapshotId,
      originalText: '',
      nodeKeys: [],
      startOffset: 0,
      endOffset: 0,
      contextBefore: '',
      contextAfter: '',
      bufferVersion,
      timestamp: Date.now(),
      documentPath,
    }
  );
}
