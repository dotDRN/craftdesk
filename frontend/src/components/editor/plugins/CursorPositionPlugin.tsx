import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  SELECTION_CHANGE_COMMAND,
} from 'lexical';
import { useUIStore } from '../../../stores/useUIStore';

export const CursorPositionPlugin = () => {
  const [editor] = useLexicalComposerContext();
  const setCursorPosition = useUIStore((s) => s.setCursorPosition);

  useEffect(() => {
    const updateCursor = () => {
      editor.getEditorState().read(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          const anchor = selection.anchor;
          const anchorNode = anchor.getNode();

          try {
            // Find root-level block ancestor (e.g. paragraph, heading, list)
            const topBlock = anchorNode.getTopLevelElementOrThrow();
            const line = topBlock.getIndexWithinParent() + 1;

            // Calculate column: sum length of previous sibling text nodes in the block + anchor offset
            let column = anchor.offset + 1;
            let prev = anchorNode.getPreviousSibling();
            while (prev) {
              column += prev.getTextContentSize();
              prev = prev.getPreviousSibling();
            }

            setCursorPosition({ line, column });
          } catch {
            // Fallback for non-standard selections
            setCursorPosition({ line: 1, column: 1 });
          }
        }
      });
    };

    // Initial check
    updateCursor();

    // Register selection change command listener
    const unregister = editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        updateCursor();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );

    // Also update on editor updates (keystrokes)
    const unregisterUpdate = editor.registerUpdateListener(() => {
      updateCursor();
    });

    return () => {
      unregister();
      unregisterUpdate();
    };
  }, [editor, setCursorPosition]);

  return null;
};
