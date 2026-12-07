import React, { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { COMMAND_PRIORITY_EDITOR } from 'lexical';
import {
  EXECUTE_AI_EDITOR_COMMANDS,
  RESTORE_AI_SNAPSHOT_COMMAND,
  executeAIEditorCommands,
  restoreCanonicalSnapshot,
} from './aiEditorCommands';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useAIAgentStore } from '../../../stores/useAIAgentStore';
import { useAIPermissionsStore } from '../../../stores/useAIPermissionsStore';

export const AIEditorCommandPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const activeEditSession = useAIAgentStore((s) => s.activeEditSession);
  const showEditHighlights = useAIPermissionsStore((s) => s.showEditHighlights);

  // Register EXECUTE_AI_EDITOR_COMMANDS & RESTORE_AI_SNAPSHOT_COMMAND
  useEffect(() => {
    const unregisterExec = editor.registerCommand(
      EXECUTE_AI_EDITOR_COMMANDS,
      (payload) => {
        const currentBufferVersion = useProposalStore.getState().currentBufferVersion;
        executeAIEditorCommands(editor, {
          ...payload,
          currentBufferVersion,
        });
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    const unregisterRestore = editor.registerCommand(
      RESTORE_AI_SNAPSHOT_COMMAND,
      ({ canonical }) => {
        restoreCanonicalSnapshot(editor, canonical);
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );

    return () => {
      unregisterExec();
      unregisterRestore();
    };
  }, [editor]);

  // Apply temporary highlight styling to AI-modified blocks while floating Keep/Undo bar is open
  useEffect(() => {
    const highlightedElements: HTMLElement[] = [];

    if (showEditHighlights && activeEditSession?.affectedBlockKeys.length) {
      for (const key of activeEditSession.affectedBlockKeys) {
        const domEl = editor.getElementByKey(key);
        if (domEl) {
          domEl.classList.add('ai-edited-block');
          highlightedElements.push(domEl);
        }
      }
    }

    return () => {
      for (const el of highlightedElements) {
        el.classList.remove('ai-edited-block');
      }
    };
  }, [editor, activeEditSession, showEditHighlights]);

  return null;
};
