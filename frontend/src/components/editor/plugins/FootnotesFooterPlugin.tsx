import React, { useEffect, useState } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $nodesOfType } from 'lexical';
import { FootnoteRefNode } from '../nodes/FootnoteRefNode';

interface FootnoteEntry {
  key: string;
  id: string;
  content: string;
}

export const FootnotesFooterPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const [footnotes, setFootnotes] = useState<FootnoteEntry[]>([]);

  useEffect(() => {
    const syncFootnotes = () => {
      editor.getEditorState().read(() => {
        const nodes = $nodesOfType(FootnoteRefNode);
        const list = nodes.map((n) => ({
          key: n.getKey(),
          id: n.getFootnoteId(),
          content: n.getContent(),
        }));
        setFootnotes(list);
      });
    };

    syncFootnotes();
    return editor.registerUpdateListener(() => {
      syncFootnotes();
    });
  }, [editor]);

  if (footnotes.length === 0) return null;

  return (
    <section
      data-testid="doc-footnotes-footer"
      className="mt-8 pt-4 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] space-y-1.5"
    >
      <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
        Footnotes
      </div>
      <ol className="space-y-1 list-none pl-0">
        {footnotes.map((fn) => (
          <li key={fn.key} className="flex items-start gap-2">
            <span className="font-mono font-semibold text-[var(--accent-text)] shrink-0">
              [{fn.id}]
            </span>
            <span className="text-[var(--text-primary)]">
              {fn.content || <em className="text-[var(--text-muted)]">(empty footnote)</em>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
};
