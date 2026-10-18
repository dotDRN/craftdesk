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
        const fullText = $getRoot().getTextContent();
        const idx = selectedText ? fullText.indexOf(selectedText) : -1;
        const { contextBefore, contextAfter } =
          idx !== -1
            ? extractSurroundingContext(fullText, idx, idx + selectedText.length)
            : { contextBefore: '', contextAfter: '' };

        snapshot = {
          id: snapshotId,
          originalText: selectedText,
          nodeKeys,
          startOffset: selection.anchor.offset,
          endOffset: selection.focus.offset,
          contextBefore,
          contextAfter,
          bufferVersion,
          timestamp: Date.now(),
          anchorKey: selection.anchor.key,
          anchorOffset: selection.anchor.offset,
          focusKey: selection.focus.key,
          focusOffset: selection.focus.offset,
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
    }
  );
}
