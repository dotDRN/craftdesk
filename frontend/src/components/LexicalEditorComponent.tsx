import { useMemo, useRef, useEffect } from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';
import { $getRoot } from 'lexical';
import type { EditorState, LexicalEditor } from 'lexical';
import type { CanonicalDocument } from '../features/formats/CanonicalDocument';
import { canonicalToLexical } from '../features/editor/CanonicalLexicalConverter';
import { SelectionMenuPlugin } from './editor/plugins/SelectionMenuPlugin';
import { ProposalPlugin } from './editor/plugins/ProposalPlugin';
import { CursorPositionPlugin } from './editor/plugins/CursorPositionPlugin';
import { GoogleDocsToolbar } from './editor/GoogleDocsToolbar';
import { useUIStore } from '../stores/useUIStore';

const theme = {
  ltr: 'text-left',
  rtl: 'text-right',
  placeholder:
    'text-[var(--text-muted)] absolute top-12 left-10 sm:top-14 sm:left-14 pointer-events-none select-none text-base font-normal',
  paragraph: 'mb-4 text-[var(--text-primary)] leading-relaxed text-base font-normal',
  quote: 'border-l-4 border-[var(--border-subtle)] pl-4 italic text-[var(--text-secondary)] mb-4 my-2',
  heading: {
    h1: 'text-3xl font-bold mb-4 mt-6 text-[var(--text-primary)] leading-tight',
    h2: 'text-2xl font-bold mb-3 mt-5 text-[var(--text-primary)] leading-tight',
    h3: 'text-xl font-bold mb-2 mt-4 text-[var(--text-primary)] leading-snug',
  },
  list: {
    ul: 'list-disc list-inside mb-4 pl-2 space-y-1 text-[var(--text-primary)]',
    ol: 'list-decimal list-inside mb-4 pl-2 space-y-1 text-[var(--text-primary)]',
  },
  text: {
    bold: 'font-bold',
    italic: 'italic',
    underline: 'underline',
    strikethrough: 'line-through',
    code: 'bg-[var(--accent-subtle)] text-[var(--accent-text)] px-1 py-0.5 rounded font-mono text-sm',
  },
  code: 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] p-4 rounded font-mono text-sm mb-4 block overflow-x-auto leading-relaxed',
};

const CanonicalInitPlugin = ({ canonical }: { canonical?: CanonicalDocument }) => {
  const [editor] = useLexicalComposerContext();
  const isInitializedRef = useRef(false);

  useEffect(() => {
    if (canonical && !isInitializedRef.current) {
      isInitializedRef.current = true;
      canonicalToLexical(editor, canonical);
    }
  }, [editor, canonical]);

  return null;
};

export interface LexicalEditorProps {
  canonicalContent?: CanonicalDocument;
  onChange: (editor: LexicalEditor, wordCount: number, charCount: number) => void;
}

export const LexicalEditorComponent = ({ canonicalContent, onChange }: LexicalEditorProps) => {
  const zoomLevel = useUIStore((s) => s.zoomLevel);

  // Reset shared status-bar state when this editor goes away (tab switch / close)
  useEffect(() => {
    return () => {
      const ui = useUIStore.getState();
      ui.setLiveStats({ wordCount: 0, charCount: 0 });
      ui.setCursorPosition({ line: 1, column: 1 });
    };
  }, []);

  const initialConfig = useMemo(
    () => ({
      namespace: 'WritingStudioEditor',
      theme,
      editorState: undefined,
      nodes: [
        HeadingNode,
        ListNode,
        ListItemNode,
        QuoteNode,
        CodeNode,
        CodeHighlightNode,
        AutoLinkNode,
        LinkNode,
      ],
      onError(error: Error) {
        console.error('Lexical Error:', error);
      },
    }),
    [],
  );

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div className="flex flex-col h-full relative overflow-hidden bg-[var(--bg-canvas)]">
        <GoogleDocsToolbar />

        {/* Google Docs-Style Writing Canvas: Neutral desk background with centered paper sheet */}
        <div
          data-testid="editor-scroll-container"
          className="flex-1 w-full flex justify-center overflow-y-auto p-6 sm:p-8 bg-[var(--bg-canvas)] relative transition-colors duration-150"
        >
          <div
            data-testid="paper-sheet"
            style={{ zoom: `${zoomLevel}%` }}
            className="w-full max-w-3xl bg-[var(--bg-page)] text-[var(--text-primary)] shadow-[var(--shadow-page)] border border-[var(--border-subtle)] rounded-xs px-10 py-12 sm:px-14 sm:py-14 min-h-[850px] relative transition-[max-width,background-color] duration-200 ease-in-out"
          >
            <RichTextPlugin
              contentEditable={
                <ContentEditable
                  data-testid="lexical-content-editable"
                  className="min-h-[750px] outline-none text-[var(--text-primary)] text-base leading-relaxed"
                />
              }
              placeholder={<div className={theme.placeholder}>Start writing...</div>}
              ErrorBoundary={LexicalErrorBoundary}
            />
            <HistoryPlugin />
            <ListPlugin />
            <LinkPlugin />
            <TabIndentationPlugin />
            <CanonicalInitPlugin canonical={canonicalContent} />
            <OnChangePlugin
              onChange={(editorState: EditorState, editor: LexicalEditor) => {
                editorState.read(() => {
                  const textContent = $getRoot().getTextContent();
                  const charCount = textContent.length;
                  const wordCount = textContent
                    .trim()
                    .split(/\s+/)
                    .filter((word) => word.length > 0).length;
                  useUIStore.getState().setLiveStats({ wordCount, charCount });
                  onChange(editor, wordCount, charCount);
                });
              }}
            />
            <CursorPositionPlugin />
            <SelectionMenuPlugin />
            <ProposalPlugin />
          </div>
        </div>
      </div>
    </LexicalComposer>
  );
};
