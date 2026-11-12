import React, { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  COMMAND_PRIORITY_EDITOR,
  $createTextNode,
  $insertNodes,
} from 'lexical';
import {
  APPLY_PROPOSAL_COMMAND,
  restoreSnapshotSelection,
} from './proposalCommands';
export type { ApplyProposalPayload } from './proposalCommands';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useWorkspaceStore } from '../../../store/useWorkspaceStore';

export const ProposalPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const setActiveEditor = useProposalStore((state) => state.setActiveEditor);

  // Expose active editor to proposal store for command dispatching
  useEffect(() => {
    setActiveEditor(editor);
    return () => {
      setActiveEditor(null);
    };
  }, [editor, setActiveEditor]);

  // Register APPLY_PROPOSAL_COMMAND
  useEffect(() => {
    return editor.registerCommand(
      APPLY_PROPOSAL_COMMAND,
      ({ proposedText, snapshot }) => {
        const store = useProposalStore.getState();
        const activeTabPath = useWorkspaceStore.getState().activeTabPath;
        if (
          snapshot.documentPath &&
          activeTabPath &&
          snapshot.documentPath !== activeTabPath
        ) {
          console.warn(
            `Cannot apply proposal: active tab (${activeTabPath}) does not match proposal target (${snapshot.documentPath}).`,
          );
          return false;
        }
        if (store.currentBufferVersion !== snapshot.bufferVersion) {
          console.warn('Cannot apply proposal: document changed (stale buffer).');
          return false;
        }

        editor.update(
          () => {
            const restored = restoreSnapshotSelection(snapshot);
            if (!restored) {
              console.warn(
                'Cannot apply proposal: target selection not found in document.',
              );
              return;
            }

            $insertNodes([$createTextNode(proposedText)]);
          },
          { tag: 'ai-proposal-apply' },
        );
        return true;
      },
      COMMAND_PRIORITY_EDITOR,
    );
  }, [editor]);

  // Track document buffer versions across updates
  useEffect(() => {
    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
      if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
        useProposalStore.getState().incrementBufferVersion();
      }
    });
  }, [editor]);

  return null;
};
