import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
  useBasicTypeaheadTriggerMatch,
} from '@lexical/react/LexicalTypeaheadMenuPlugin';
import { $createParagraphNode, $getSelection, $isRangeSelection, type TextNode } from 'lexical';
import { $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { $createCodeNode } from '@lexical/code';
import { $setBlocksType } from '@lexical/selection';
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
} from '@lexical/list';
import { INSERT_HORIZONTAL_RULE_COMMAND } from '@lexical/react/LexicalHorizontalRuleNode';
import { INSERT_TABLE_COMMAND } from '@lexical/table';
import {
  Bookmark,
  Code,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  ListTree,
  MessageSquareQuote,
  MessageSquareWarning,
  Minus,
  Pilcrow,
  Quote,
  Scissors,
  Table,
} from 'lucide-react';
import { INSERT_CALLOUT_COMMAND } from '../nodes/CalloutNode';
import { INSERT_PAGE_BREAK_COMMAND } from '../nodes/PageBreakNode';
import { INSERT_BOOKMARK_COMMAND, slugifyBookmarkId } from '../nodes/BookmarkNode';
import { INSERT_FOOTNOTE_COMMAND } from '../nodes/FootnoteRefNode';
import { INSERT_TOC_COMMAND } from '../nodes/TableOfContentsNode';

class SlashMenuOption extends MenuOption {
  title: string;
  keywords: string[];
  iconNode: React.ReactNode;
  onSelect: () => void;

  constructor(
    title: string,
    options: { keywords: string[]; icon: React.ReactNode; onSelect: () => void },
  ) {
    super(title);
    this.title = title;
    this.keywords = options.keywords;
    this.iconNode = options.icon;
    this.onSelect = options.onSelect;
  }
}

export const SlashCommandPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const [queryString, setQueryString] = useState<string | null>(null);

  const checkForTriggerMatch = useBasicTypeaheadTriggerMatch('/', {
    minLength: 0,
  });

  const baseOptions = useMemo(() => {
    const setBlock = (factory: () => any) => {
      editor.update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          $setBlocksType(selection, factory);
        }
      });
    };

    return [
      new SlashMenuOption('Paragraph', {
        keywords: ['text', 'normal', 'p'],
        icon: <Pilcrow size={14} />,
        onSelect: () => setBlock(() => $createParagraphNode()),
      }),
      new SlashMenuOption('Heading 1', {
        keywords: ['h1', 'title', 'header'],
        icon: <Heading1 size={14} />,
        onSelect: () => setBlock(() => $createHeadingNode('h1')),
      }),
      new SlashMenuOption('Heading 2', {
        keywords: ['h2', 'subtitle'],
        icon: <Heading2 size={14} />,
        onSelect: () => setBlock(() => $createHeadingNode('h2')),
      }),
      new SlashMenuOption('Heading 3', {
        keywords: ['h3', 'subheading'],
        icon: <Heading3 size={14} />,
        onSelect: () => setBlock(() => $createHeadingNode('h3')),
      }),
      new SlashMenuOption('Table (3×3)', {
        keywords: ['table', 'grid', 'rows', 'columns'],
        icon: <Table size={14} />,
        onSelect: () =>
          editor.dispatchCommand(INSERT_TABLE_COMMAND, {
            columns: '3',
            rows: '3',
            includeHeaders: true,
          }),
      }),
      new SlashMenuOption('Checklist', {
        keywords: ['todo', 'task', 'checkbox', 'check'],
        icon: <ListChecks size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined),
      }),
      new SlashMenuOption('Bulleted List', {
        keywords: ['ul', 'bullets', 'list'],
        icon: <List size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
      }),
      new SlashMenuOption('Numbered List', {
        keywords: ['ol', 'numbers', 'ordered'],
        icon: <ListOrdered size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
      }),
      new SlashMenuOption('Quote', {
        keywords: ['blockquote', 'citation'],
        icon: <Quote size={14} />,
        onSelect: () => setBlock(() => $createQuoteNode()),
      }),
      new SlashMenuOption('Callout: Note', {
        keywords: ['callout', 'note', 'alert', 'admonition'],
        icon: <MessageSquareWarning size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_CALLOUT_COMMAND, 'note'),
      }),
      new SlashMenuOption('Callout: Warning', {
        keywords: ['callout', 'warning', 'caution'],
        icon: <MessageSquareWarning size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_CALLOUT_COMMAND, 'warning'),
      }),
      new SlashMenuOption('Code Block', {
        keywords: ['code', 'pre', 'snippet'],
        icon: <Code size={14} />,
        onSelect: () => setBlock(() => $createCodeNode()),
      }),
      new SlashMenuOption('Horizontal Divider', {
        keywords: ['hr', 'divider', 'line', 'separator'],
        icon: <Minus size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined),
      }),
      new SlashMenuOption('Page Break', {
        keywords: ['pagebreak', 'page', 'break'],
        icon: <Scissors size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_PAGE_BREAK_COMMAND, undefined),
      }),
      new SlashMenuOption('Bookmark', {
        keywords: ['bookmark', 'anchor', 'jump'],
        icon: <Bookmark size={14} />,
        onSelect: () => {
          const label = `Bookmark ${Date.now().toString(36).slice(-3)}`;
          editor.dispatchCommand(INSERT_BOOKMARK_COMMAND, {
            id: slugifyBookmarkId(label),
            label,
          });
        },
      }),
      new SlashMenuOption('Footnote', {
        keywords: ['footnote', 'citation', 'note'],
        icon: <MessageSquareQuote size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_FOOTNOTE_COMMAND, {}),
      }),
      new SlashMenuOption('Table of Contents', {
        keywords: ['toc', 'contents', 'index'],
        icon: <ListTree size={14} />,
        onSelect: () => editor.dispatchCommand(INSERT_TOC_COMMAND, 6),
      }),
    ];
  }, [editor]);

  const options = useMemo(() => {
    if (!queryString) return baseOptions;
    const q = queryString.toLowerCase();
    return baseOptions.filter(
      (opt) =>
        opt.title.toLowerCase().includes(q) ||
        opt.keywords.some((kw) => kw.includes(q)),
    );
  }, [baseOptions, queryString]);

  const onSelectOption = (
    selectedOption: SlashMenuOption,
    nodeToRemove: TextNode | null,
    closeMenu: () => void,
  ) => {
    editor.update(() => {
      nodeToRemove?.remove();
    });
    closeMenu();
    selectedOption.onSelect();
  };

  return (
    <LexicalTypeaheadMenuPlugin<SlashMenuOption>
      onQueryChange={setQueryString}
      onSelectOption={onSelectOption}
      triggerFn={checkForTriggerMatch}
      options={options}
      menuRenderFn={(
        anchorElementRef,
        { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex },
      ) => {
        if (!anchorElementRef.current || options.length === 0) {
          return null;
        }
        return createPortal(
          <div
            data-testid="slash-command-menu"
            className="w-60 max-h-72 overflow-y-auto rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl py-1 z-50 text-xs text-[var(--text-primary)]"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
              Insert Block
            </div>
            {options.map((option, i) => {
              const isSelected = selectedIndex === i;
              return (
                <button
                  key={option.key}
                  type="button"
                  ref={option.setRefElement}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightedIndex(i)}
                  onClick={() => selectOptionAndCleanUp(option)}
                  className={`w-full text-left px-3 py-1.5 flex items-center gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                      : 'hover:bg-[var(--accent-subtle)]/60'
                  }`}
                >
                  <span className="text-[var(--text-muted)] shrink-0">{option.iconNode}</span>
                  <span className="truncate">{option.title}</span>
                </button>
              );
            })}
          </div>,
          anchorElementRef.current,
        );
      }}
    />
  );
};
