import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isRangeSelection,
  $getRoot,
  SELECTION_CHANGE_COMMAND,
  COMMAND_PRIORITY_LOW,
} from 'lexical';
import { FloatingActionMenu } from '../FloatingActionMenu';
import { extractSurroundingContext } from '../../../types/selection';
import type { SelectionSnapshot } from '../../../types/selection';
import { useProposalStore } from '../../../stores/useProposalStore';
import type { OperationId } from '../../../core/operations/OperationRegistry';

export const SelectionMenuPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [pendingSnapshot, setPendingSnapshot] =
    useState<SelectionSnapshot | null>(null);
  const bufferVersionRef = useRef<number>(1);

  const updateSelection = useCallback(() => {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || selection.isCollapsed()) {
        setPosition(null);
        setPendingSnapshot(null);
        return;
      }

      const selectedText = selection.getTextContent();
      if (!selectedText || selectedText.trim().length === 0) {
        setPosition(null);
        setPendingSnapshot(null);
        return;
      }

      // Check DOM selection and bounding rect
      const domSelection = window.getSelection();
      if (!domSelection || domSelection.rangeCount === 0) {
        setPosition(null);
        setPendingSnapshot(null);
        return;
      }

      const domRange = domSelection.getRangeAt(0);
      const rect = domRange.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setPosition(null);
        setPendingSnapshot(null);
        return;
      }

      // Extract node keys
      const nodes = selection.getNodes();
      const nodeKeys = nodes.map((n) => n.getKey());

      const root = $getRoot();
      const fullText = root.getTextContent();

      // Find character offsets in document
      const matchIndex = fullText.indexOf(selectedText);
      const startOffset = matchIndex !== -1 ? matchIndex : selection.anchor.offset;
      const endOffset = startOffset + selectedText.length;

      // Extract surrounding context up to 500 characters
      const { contextBefore, contextAfter } = extractSurroundingContext(
        fullText,
        startOffset,
        endOffset,
        500,
      );

      const snapshotId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `snapshot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      const snapshot: SelectionSnapshot = {
        id: snapshotId,
        originalText: selectedText,
        nodeKeys,
        startOffset,
        endOffset,
        contextBefore,
        contextAfter,
        bufferVersion: useProposalStore.getState().currentBufferVersion,
        timestamp: Date.now(),
        anchorKey: selection.anchor.key,
        anchorOffset: selection.anchor.offset,
        focusKey: selection.focus.key,
        focusOffset: selection.focus.offset,
      };

      setPendingSnapshot(snapshot);
      setPosition({
        top: rect.top - 42,
        left: rect.left + rect.width / 2,
      });
    });
  }, [editor]);

  // Listen to selection changes and buffer updates
  useEffect(() => {
    const unregisterCommand = editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        updateSelection();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterUpdate = editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves }) => {
        if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
          bufferVersionRef.current += 1;
        }
        updateSelection();
      },
    );

    return () => {
      unregisterCommand();
      unregisterUpdate();
    };
  }, [editor, updateSelection]);

  // Reposition or update on scroll
  useEffect(() => {
    const handleScroll = () => {
      updateSelection();
    };

    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [updateSelection]);

  const handleSelectOperation = (operationId: OperationId) => {
    if (pendingSnapshot) {
      const store = useProposalStore.getState();
      store.setSnapshot(pendingSnapshot, operationId);
      store.openPanel();
    }
    setPosition(null);
    setPendingSnapshot(null);
  };

  const handleRewrite = () => {
    handleSelectOperation('rewrite');
  };

  const handleClose = () => {
    setPosition(null);
    setPendingSnapshot(null);
  };

  return (
    <FloatingActionMenu
      position={position}
      onRewrite={handleRewrite}
      onSelectOperation={handleSelectOperation}
      onClose={handleClose}
    />
  );
};
