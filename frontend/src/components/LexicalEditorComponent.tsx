import { useMemo, useRef, useEffect, useState } from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ClickableLinkPlugin } from '@lexical/react/LexicalClickableLinkPlugin';
import { AutoLinkPlugin } from '@lexical/react/LexicalAutoLinkPlugin';
import { HorizontalRulePlugin } from '@lexical/react/LexicalHorizontalRulePlugin';
import {
  HorizontalRuleNode,
  $createHorizontalRuleNode,
  $isHorizontalRuleNode,
} from '@lexical/react/LexicalHorizontalRuleNode';
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { TablePlugin } from '@lexical/react/LexicalTablePlugin';
import { TableNode, TableRowNode, TableCellNode } from '@lexical/table';
import { CalloutNode } from './editor/nodes/CalloutNode';
import { PageBreakNode } from './editor/nodes/PageBreakNode';
import { ImageNode } from './editor/nodes/ImageNode';
import { BookmarkNode } from './editor/nodes/BookmarkNode';
import { FootnoteRefNode } from './editor/nodes/FootnoteRefNode';
import { TableOfContentsNode } from './editor/nodes/TableOfContentsNode';
import { TableActionPlugin } from './editor/plugins/TableActionPlugin';
import { RichBlocksCommandPlugin } from './editor/plugins/RichBlocksCommandPlugin';
import { FootnotesFooterPlugin } from './editor/plugins/FootnotesFooterPlugin';
import { SlashCommandPlugin } from './editor/plugins/SlashCommandPlugin';
import { FindReplaceBar } from './editor/FindReplaceBar';
import {
  AutoLinkNode,
  LinkNode,
  autoLinkUrlMatcher,
  autoLinkEmailMatcher,
} from '@lexical/link';
import {
  CHECK_LIST,
  TRANSFORMERS,
  type ElementTransformer,
  type Transformer,
} from '@lexical/markdown';
import { $getRoot } from 'lexical';
import type { EditorState, LexicalEditor, LexicalNode } from 'lexical';
import type { CanonicalDocument } from '../features/formats/CanonicalDocument';
import { canonicalToLexical } from '../features/editor/CanonicalLexicalConverter';
import { SelectionMenuPlugin } from './editor/plugins/SelectionMenuPlugin';
import { ProposalPlugin } from './editor/plugins/ProposalPlugin';
import { AIEditorCommandPlugin } from './editor/plugins/AIEditorCommandPlugin';
import { CursorPositionPlugin } from './editor/plugins/CursorPositionPlugin';
import { PaginationPlugin } from './editor/plugins/PaginationPlugin';
import { GoogleDocsToolbar } from './editor/GoogleDocsToolbar';
import { slugifyHeading } from './editor/LinkPopover';
import { useUIStore } from '../stores/useUIStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { getEffectivePageConfig, getUsablePageHeight } from '../core/layout/pageConfig';

const HR_TRANSFORMER: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  export: (node: LexicalNode) => ($isHorizontalRuleNode(node) ? '---' : null),
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode, _children, _match, isImport) => {
    const line = $createHorizontalRuleNode();
    if (isImport || parentNode.getNextSibling() != null) {
      parentNode.replace(line);
    } else {
      parentNode.insertBefore(line);
    }
    line.selectNext();
  },
  type: 'element',
};

const STUDIO_MARKDOWN_TRANSFORMERS: Transformer[] = [
  HR_TRANSFORMER,
  CHECK_LIST,
  ...TRANSFORMERS,
];

const AUTO_LINK_MATCHERS = [autoLinkUrlMatcher, autoLinkEmailMatcher];

const theme = {
  ltr: 'text-left',
  rtl: 'text-right',
  placeholder:
    'text-[var(--text-muted)] absolute pointer-events-none select-none text-base font-normal',
  paragraph: 'mb-4 text-[var(--text-primary)] leading-relaxed text-base font-normal',
  quote:
    'border-l-4 border-[var(--border-subtle)] pl-4 italic text-[var(--text-secondary)] mb-4 my-2',
  heading: {
    h1: 'text-3xl font-bold mb-4 mt-6 text-[var(--text-primary)] leading-tight',
    h2: 'text-2xl font-bold mb-3 mt-5 text-[var(--text-primary)] leading-tight',
    h3: 'text-xl font-bold mb-2 mt-4 text-[var(--text-primary)] leading-snug',
    h4: 'text-lg font-semibold mb-2 mt-3 text-[var(--text-primary)] leading-snug',
    h5: 'text-base font-semibold mb-1.5 mt-3 text-[var(--text-primary)] leading-snug',
    h6: 'text-sm font-semibold uppercase tracking-wide mb-1.5 mt-2 text-[var(--text-secondary)] leading-snug',
  },
  list: {
    ul: 'list-disc list-inside mb-4 pl-2 space-y-1 text-[var(--text-primary)]',
    ol: 'list-decimal list-inside mb-4 pl-2 space-y-1 text-[var(--text-primary)]',
    checklist: 'doc-checklist',
    listitem: 'my-0.5',
    listitemChecked: 'doc-listitem-checked',
    listitemUnchecked: 'doc-listitem-unchecked',
    nested: {
      listitem: 'doc-nested-listitem',
    },
  },
  text: {
    bold: 'font-bold',
    italic: 'italic',
    underline: 'underline',
    strikethrough: 'line-through',
    code: 'bg-[var(--accent-subtle)] text-[var(--accent-text)] px-1 py-0.5 rounded font-mono text-sm',
    subscript: 'doc-text-subscript',
    superscript: 'doc-text-superscript',
    highlight: 'doc-text-highlight',
  },
  link: 'doc-link',
  hr: 'doc-hr',
  table: 'doc-table',
  tableRow: 'doc-table-row',
  tableCell: 'doc-table-cell',
  tableCellHeader: 'doc-table-cell-header',
  tableCellSelected: 'doc-table-cell-selected',
  tableScrollableWrapper: 'overflow-x-auto max-w-full',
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

/**
 * Intercepts clicks on internal `#slug` links so jumping to a heading or bookmark
 * scrolls smoothly inside the document canvas rather than navigating the webview.
 */
const InternalAnchorClickPlugin = () => {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const rootEl = editor.getRootElement();
    if (!rootEl) return;

    const handleClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest('a');
      if (!target) return;
      const href = target.getAttribute('href');
      if (!href || !href.startsWith('#')) return;

      e.preventDefault();
      e.stopPropagation();
      const targetSlug = href.slice(1);
      if (!targetSlug) return;

      const byId = rootEl.querySelector(`[id="${CSS.escape ? CSS.escape(targetSlug) : targetSlug}"]`);
      if (byId) {
        if (typeof (byId as HTMLElement).scrollIntoView === 'function') {
          (byId as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }

      // Fallback: match heading text by slug
      const headings = Array.from(rootEl.querySelectorAll('h1, h2, h3, h4, h5, h6'));
      for (const h of headings) {
        if (slugifyHeading(h.textContent || '') === targetSlug) {
          if (typeof (h as HTMLElement).scrollIntoView === 'function') {
            (h as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          break;
        }
      }
    };

    rootEl.addEventListener('click', handleClick);
    return () => rootEl.removeEventListener('click', handleClick);
  }, [editor]);

  return null;
};

const EditorCorePlugins = ({
  canonicalContent,
  onChange,
}: {
  canonicalContent?: CanonicalDocument;
  onChange: (editor: LexicalEditor, wordCount: number, charCount: number) => void;
}) => (
  <>
    <HistoryPlugin />
    <ListPlugin />
    <CheckListPlugin />
    <HorizontalRulePlugin />
    <TablePlugin
      hasCellMerge={false}
      hasCellBackgroundColor={true}
      hasTabHandler={true}
      hasHorizontalScroll={true}
    />
    <TableActionPlugin />
    <RichBlocksCommandPlugin />
    <SlashCommandPlugin />
    <LinkPlugin />
    <ClickableLinkPlugin newTab={true} />
    <AutoLinkPlugin matchers={AUTO_LINK_MATCHERS} />
    <TabIndentationPlugin />
    <MarkdownShortcutPlugin transformers={STUDIO_MARKDOWN_TRANSFORMERS} />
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
    <InternalAnchorClickPlugin />
    <CursorPositionPlugin />
    <SelectionMenuPlugin />
    <ProposalPlugin />
    <AIEditorCommandPlugin />
    <PaginationPlugin />
    <FootnotesFooterPlugin />
  </>
);

export interface LexicalEditorProps {
  canonicalContent?: CanonicalDocument;
  onChange: (editor: LexicalEditor, wordCount: number, charCount: number) => void;
}

export const LexicalEditorComponent = ({ canonicalContent, onChange }: LexicalEditorProps) => {
  const zoomLevel = useUIStore((s) => s.zoomLevel);
  const layoutMode = useUIStore((s) => s.layoutMode);
  const pageSize = useUIStore((s) => s.pageSize);
  const pageCount = useUIStore((s) => s.pageCount);

  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const openTabs = useWorkspaceStore((s) => s.openTabs);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);
  const documentName = activeTab?.name || 'Untitled Document';

  const [isFindOpen, setIsFindOpen] = useState(false);
  const [showReplaceRow, setShowReplaceRow] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowReplaceRow(false);
        setIsFindOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setShowReplaceRow(true);
        setIsFindOpen(true);
      }
    };
    const onCustomOpenFind = () => {
      setShowReplaceRow(false);
      setIsFindOpen(true);
    };
    const onCustomOpenReplace = () => {
      setShowReplaceRow(true);
      setIsFindOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('writing-studio:open-find', onCustomOpenFind);
    window.addEventListener('writing-studio:open-replace', onCustomOpenReplace);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('writing-studio:open-find', onCustomOpenFind);
      window.removeEventListener('writing-studio:open-replace', onCustomOpenReplace);
    };
  }, []);

  const layoutSettings = useSettingsStore((s) => s.layout);
  const editorSettings = useSettingsStore((s) => s.editor);
  const showPageHeadersFooters = useSettingsStore((s) => s.appearance.showPageHeadersFooters);
  const pageConfig = getEffectivePageConfig(pageSize, layoutSettings);
  const usableHeight = getUsablePageHeight(pageConfig);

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
        HorizontalRuleNode,
        TableNode,
        TableRowNode,
        TableCellNode,
        CalloutNode,
        PageBreakNode,
        ImageNode,
        BookmarkNode,
        FootnoteRefNode,
        TableOfContentsNode,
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
        <FindReplaceBar
          isOpen={isFindOpen}
          showReplaceInitial={showReplaceRow}
          onClose={() => setIsFindOpen(false)}
        />

        {/* Google Docs-Style Writing Canvas: Neutral desk background */}
        <div
          data-testid="editor-scroll-container"
          className="flex-1 w-full overflow-auto p-6 sm:p-8 pb-32 bg-[var(--bg-canvas)] relative transition-colors duration-150"
        >
          <div className="min-w-full w-fit mx-auto flex justify-center">
            {layoutMode === 'continuous' ? (
              /* Mode A: Continuous writing mode — vertically expanding single page */
              <div
                data-testid="paper-sheet"
                style={{
                  zoom: `${zoomLevel}%`,
                  maxWidth: `${editorSettings.continuousMaxWidthPx}px`,
                }}
                className={`w-full ${
                  editorSettings.continuousMaxWidthPx === 768 ? 'max-w-3xl ' : ''
                }bg-[var(--bg-page)] text-[var(--text-primary)] shadow-[var(--shadow-page)] border border-[var(--border-subtle)] rounded-xs px-10 py-12 sm:px-14 sm:py-14 min-h-[850px] relative transition-[max-width,background-color] duration-200 ease-in-out h-fit overflow-x-hidden`}
              >
                <RichTextPlugin
                  contentEditable={
                    <ContentEditable
                      data-testid="lexical-content-editable"
                      spellCheck={editorSettings.spellCheck}
                      style={{
                        fontFamily: editorSettings.defaultFontFamily,
                        fontSize: `${editorSettings.defaultFontSizePt}pt`,
                        lineHeight: editorSettings.defaultLineSpacing,
                      }}
                      className="min-h-[750px] outline-none min-w-0 max-w-full flow-root text-[var(--text-primary)] break-words [overflow-wrap:anywhere] lexical-prose-content"
                    />
                  }
                  placeholder={
                    <div className={`${theme.placeholder} top-12 left-10 sm:top-14 sm:left-14`}>
                      Start writing...
                    </div>
                  }
                  ErrorBoundary={LexicalErrorBoundary}
                />
                <EditorCorePlugins canonicalContent={canonicalContent} onChange={onChange} />
              </div>
            ) : (
              /* Mode B: Paginated writing mode — discrete visual pages with margins, headers, and footers */
              <div
                data-testid="paginated-canvas-container"
                style={{
                  zoom: `${zoomLevel}%`,
                  width: `${pageConfig.width}px`,
                  minHeight: `${pageCount * pageConfig.height + Math.max(0, pageCount - 1) * pageConfig.pageGap}px`,
                }}
                className="relative mx-auto shrink-0 overflow-x-hidden transition-[width,background-color] duration-200 ease-in-out flex flex-col items-center"
              >
                {/* Background Multi-Page Sheets Layer */}
                <div
                  data-testid="page-sheets-layer"
                  className="absolute top-0 left-0 pointer-events-none flex flex-col z-0 select-none"
                  style={{ width: `${pageConfig.width}px`, gap: `${pageConfig.pageGap}px` }}
                >
                  {Array.from({ length: pageCount }).map((_, index) => {
                    const pageNum = index + 1;
                    return (
                      <div
                        key={pageNum}
                        data-testid="paper-sheet"
                        data-page-number={pageNum}
                        style={{
                          width: `${pageConfig.width}px`,
                          height: `${pageConfig.height}px`,
                        }}
                        className="bg-[var(--bg-page)] text-[var(--text-primary)] shadow-[var(--shadow-page)] border border-[var(--border-subtle)] rounded-xs relative shrink-0 overflow-hidden transition-colors duration-150"
                      >
                        {showPageHeadersFooters && (
                          <>
                            {/* Page Header */}
                            <div
                              data-testid={`page-header-${pageNum}`}
                              className="absolute top-5 left-14 right-14 flex justify-between items-center text-[11px] text-[var(--text-muted)] select-none border-b border-[var(--border-subtle)]/30 pb-1"
                            >
                              <span className="truncate max-w-[240px] font-medium text-[var(--text-secondary)]">
                                {documentName}
                              </span>
                              <span className="uppercase tracking-wider font-mono text-[10px]">
                                {pageConfig.name}
                              </span>
                            </div>

                            {/* Page Footer */}
                            <div
                              data-testid={`page-footer-${pageNum}`}
                              className="absolute bottom-5 left-14 right-14 flex justify-between items-center text-[11px] text-[var(--text-muted)] select-none border-t border-[var(--border-subtle)]/30 pt-1"
                            >
                              <span className="text-[10px] text-[var(--text-muted)]">
                                Writing Studio
                              </span>
                              <span
                                data-testid={`page-number-${pageNum}`}
                                className="font-medium font-mono text-[11px]"
                              >
                                Page {pageNum} of {pageCount}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Foreground Content Layer */}
                <div
                  data-testid="paginated-foreground-layer"
                  className="relative z-10 box-border overflow-x-hidden"
                  style={{
                    width: `${pageConfig.width}px`,
                    paddingTop: `${pageConfig.marginTop}px`,
                    paddingBottom: `${pageConfig.marginBottom}px`,
                    paddingLeft: `${pageConfig.marginLeft}px`,
                    paddingRight: `${pageConfig.marginRight}px`,
                  }}
                >
                  <RichTextPlugin
                    contentEditable={
                      <ContentEditable
                        data-testid="lexical-content-editable"
                        spellCheck={editorSettings.spellCheck}
                        style={{
                          minHeight: `${usableHeight}px`,
                          fontFamily: editorSettings.defaultFontFamily,
                          fontSize: `${editorSettings.defaultFontSizePt}pt`,
                          lineHeight: editorSettings.defaultLineSpacing,
                        }}
                        className="outline-none min-w-0 max-w-full flow-root text-[var(--text-primary)] break-words [overflow-wrap:anywhere] lexical-prose-content"
                      />
                    }
                    placeholder={
                      <div
                        className={theme.placeholder}
                        style={{
                          top: `${pageConfig.marginTop}px`,
                          left: `${pageConfig.marginLeft}px`,
                        }}
                      >
                        Start writing...
                      </div>
                    }
                    ErrorBoundary={LexicalErrorBoundary}
                  />
                  <EditorCorePlugins canonicalContent={canonicalContent} onChange={onChange} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </LexicalComposer>
  );
};
