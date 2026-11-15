import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $getRoot,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  CAN_UNDO_COMMAND,
  CAN_REDO_COMMAND,
  UNDO_COMMAND,
  REDO_COMMAND,
  FORMAT_TEXT_COMMAND,
  FORMAT_ELEMENT_COMMAND,
  SELECTION_CHANGE_COMMAND,
  INDENT_CONTENT_COMMAND,
  OUTDENT_CONTENT_COMMAND,
  $createParagraphNode,
} from 'lexical';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
} from '@lexical/rich-text';
import {
  $isListNode,
  ListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { $createCodeNode, $isCodeNode } from '@lexical/code';
import { TOGGLE_LINK_COMMAND } from '@lexical/link';
import { $setBlocksType, $patchStyleText } from '@lexical/selection';
import { $getNearestNodeOfType, $findMatchingParent } from '@lexical/utils';
import {
  RotateCcw,
  RotateCw,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Indent,
  Outdent,
  Link,
  ChevronDown,
  BookOpen,
  FileText,
} from 'lucide-react';
import { useUIStore } from '../../stores/useUIStore';
import { PAGE_CONFIGS } from '../../core/layout/pageConfig';
import type { PageSizeName } from '../../core/layout/pageConfig';

const BLOCK_LABELS: Record<string, string> = {
  paragraph: 'Normal text',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  quote: 'Quote',
  code: 'Code block',
  codeblock: 'Code block',
  bullet: 'Bulleted list',
  number: 'Numbered list',
};

const FONT_FAMILIES = [
  { label: 'Inter (Sans)', value: 'Inter, system-ui, sans-serif' },
  { label: 'Georgia (Serif)', value: 'Georgia, serif' },
  { label: 'Garamond (Serif)', value: 'Garamond, serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
];

const FONT_SIZES = [10, 11, 12, 14, 18, 24];

export const GoogleDocsToolbar: React.FC = () => {
  const [editor] = useLexicalComposerContext();

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [isCode, setIsCode] = useState(false);
  const [blockType, setBlockType] = useState('paragraph');
  const [fontFamily, setFontFamily] = useState('Inter, system-ui, sans-serif');
  const [fontSize, setFontSize] = useState(11);

  const [isStyleMenuOpen, setIsStyleMenuOpen] = useState(false);
  const [isFontMenuOpen, setIsFontMenuOpen] = useState(false);
  const [isAlignMenuOpen, setIsAlignMenuOpen] = useState(false);
  const [isPageSizeMenuOpen, setIsPageSizeMenuOpen] = useState(false);

  const styleMenuRef = useRef<HTMLDivElement>(null);
  const fontMenuRef = useRef<HTMLDivElement>(null);
  const alignMenuRef = useRef<HTMLDivElement>(null);
  const pageSizeMenuRef = useRef<HTMLDivElement>(null);

  const layoutMode = useUIStore((s) => s.layoutMode);
  const setLayoutMode = useUIStore((s) => s.setLayoutMode);
  const pageSize = useUIStore((s) => s.pageSize);
  const setPageSize = useUIStore((s) => s.setPageSize);

  // Close menus when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (styleMenuRef.current && !styleMenuRef.current.contains(e.target as Node)) {
        setIsStyleMenuOpen(false);
      }
      if (fontMenuRef.current && !fontMenuRef.current.contains(e.target as Node)) {
        setIsFontMenuOpen(false);
      }
      if (alignMenuRef.current && !alignMenuRef.current.contains(e.target as Node)) {
        setIsAlignMenuOpen(false);
      }
      if (pageSizeMenuRef.current && !pageSizeMenuRef.current.contains(e.target as Node)) {
        setIsPageSizeMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsStyleMenuOpen(false);
        setIsFontMenuOpen(false);
        setIsAlignMenuOpen(false);
        setIsPageSizeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const updateToolbar = useCallback(() => {
    const selection = $getSelection();
    if ($isRangeSelection(selection)) {
      setIsBold(selection.hasFormat('bold'));
      setIsItalic(selection.hasFormat('italic'));
      setIsUnderline(selection.hasFormat('underline'));
      setIsStrikethrough(selection.hasFormat('strikethrough'));
      setIsCode(selection.hasFormat('code'));

      const anchorNode = selection.anchor.getNode();
      let element =
        anchorNode.getKey() === 'root'
          ? anchorNode
          : $findMatchingParent(anchorNode, (e) => {
              const parent = e.getParent();
              return parent !== null && $isRootOrShadowRoot(parent);
            });

      if (element === null) {
        element = anchorNode.getTopLevelElementOrThrow();
      }

      if ($isListNode(element)) {
        const parentList = $getNearestNodeOfType(anchorNode, ListNode);
        const type = parentList ? parentList.getListType() : element.getListType();
        setBlockType(type);
      } else {
        const type = $isHeadingNode(element)
          ? element.getTag()
          : $isQuoteNode(element)
            ? 'quote'
            : $isCodeNode(element)
              ? 'code'
              : element.getType();
        setBlockType(type);
      }
    }
  }, []);

  useEffect(() => {
    const unregisterUndo = editor.registerCommand(
      CAN_UNDO_COMMAND,
      (payload: boolean) => {
        setCanUndo(payload);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

    const unregisterRedo = editor.registerCommand(
      CAN_REDO_COMMAND,
      (payload: boolean) => {
        setCanRedo(payload);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );

    const unregisterSelection = editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        updateToolbar();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );

    const unregisterUpdate = editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        updateToolbar();
      });
    });

    return () => {
      unregisterUndo();
      unregisterRedo();
      unregisterSelection();
      unregisterUpdate();
    };
  }, [editor, updateToolbar]);

  // Helper to ensure an active selection before applying formatting
  const getOrInitSelection = () => {
    let selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      selection = $getRoot().selectEnd();
    }
    return selection;
  };

  // Block Formatting Handlers
  const formatParagraph = () => {
    setIsStyleMenuOpen(false);
    if (blockType === 'bullet' || blockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.update(() => {
        const selection = getOrInitSelection();
        if ($isRangeSelection(selection)) {
          $setBlocksType(selection, () => $createParagraphNode());
        }
      });
    }
    editor.focus();
  };

  const formatHeading = (headingSize: 'h1' | 'h2' | 'h3') => {
    setIsStyleMenuOpen(false);
    if (blockType === 'bullet' || blockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    }
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createHeadingNode(headingSize));
      }
    });
    editor.focus();
  };

  const formatQuote = () => {
    setIsStyleMenuOpen(false);
    if (blockType === 'bullet' || blockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    }
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createQuoteNode());
      }
    });
    editor.focus();
  };

  const formatCode = () => {
    setIsStyleMenuOpen(false);
    if (blockType === 'bullet' || blockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    }
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $setBlocksType(selection, () => $createCodeNode());
      }
    });
    editor.focus();
  };

  const handleBulletList = () => {
    if (blockType === 'bullet') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
    }
    editor.focus();
  };

  const handleNumberedList = () => {
    if (blockType === 'number') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
    }
    editor.focus();
  };

  const formatInline = (format: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code') => {
    editor.update(() => {
      getOrInitSelection();
    });
    editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
    editor.focus();
  };

  const formatAlignment = (alignment: 'left' | 'center' | 'right' | 'justify') => {
    editor.update(() => {
      getOrInitSelection();
    });
    editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, alignment);
    setIsAlignMenuOpen(false);
    editor.focus();
  };

  const applyFontFamily = (family: string) => {
    setFontFamily(family);
    setIsFontMenuOpen(false);
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $patchStyleText(selection, { 'font-family': family });
      }
    });
    editor.focus();
  };

  const applyFontSize = (sizePt: number) => {
    setFontSize(sizePt);
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $patchStyleText(selection, { 'font-size': `${sizePt}pt` });
      }
    });
    editor.focus();
  };

  const handleDecreaseFontSize = () => {
    const prev = [...FONT_SIZES].reverse().find((s) => s < fontSize) || FONT_SIZES[0];
    applyFontSize(prev);
  };

  const handleIncreaseFontSize = () => {
    const next = FONT_SIZES.find((s) => s > fontSize) || FONT_SIZES[FONT_SIZES.length - 1];
    applyFontSize(next);
  };

  const insertLink = () => {
    const url = window.prompt('Enter link URL (e.g. https://example.com):');
    if (url !== null) {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, url.trim() ? url.trim() : null);
      editor.focus();
    }
  };

  return (
    <div
      data-testid="google-docs-toolbar"
      className="min-h-10 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] text-[var(--text-primary)] px-3 py-1 flex flex-wrap items-center gap-y-0.5 gap-x-0.5 shrink-0 select-none z-30 relative overflow-visible transition-colors duration-150"
    >
      {/* Group 1: Undo & Redo */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.dispatchCommand(UNDO_COMMAND, undefined);
            editor.focus();
          }}
          disabled={!canUndo}
          data-testid="toolbar-undo-btn"
          className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <RotateCcw size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.dispatchCommand(REDO_COMMAND, undefined);
            editor.focus();
          }}
          disabled={!canRedo}
          data-testid="toolbar-redo-btn"
          className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
        >
          <RotateCw size={14} />
        </button>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 2: Block Styles Dropdown */}
      <div ref={styleMenuRef} className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            setIsStyleMenuOpen((prev) => {
              const next = !prev;
              if (next) {
                setIsFontMenuOpen(false);
                setIsAlignMenuOpen(false);
                setIsPageSizeMenuOpen(false);
              }
              return next;
            })
          }
          data-testid="toolbar-style-dropdown"
          className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer min-w-[105px] justify-between"
          title="Styles"
          aria-label="Styles menu"
          aria-expanded={isStyleMenuOpen}
        >
          <span className="truncate">{BLOCK_LABELS[blockType] || 'Normal text'}</span>
          <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0" />
        </button>

        {isStyleMenuOpen && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1 w-48 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
          >
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={formatParagraph}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer ${
                blockType === 'paragraph' ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
              }`}
            >
              Normal text
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatHeading('h1')}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer font-bold text-base ${
                blockType === 'h1' ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
              }`}
            >
              Heading 1
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatHeading('h2')}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer font-bold text-sm ${
                blockType === 'h2' ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
              }`}
            >
              Heading 2
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatHeading('h3')}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer font-bold text-xs ${
                blockType === 'h3' ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
              }`}
            >
              Heading 3
            </button>
            <div className="h-px bg-[var(--border-subtle)] my-1" />
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={formatQuote}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer italic ${
                blockType === 'quote' ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              Quote
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={formatCode}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer font-mono ${
                blockType === 'code' || blockType === 'codeblock'
                  ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Code Block
            </button>
          </div>
        )}
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 3: Font Family Dropdown */}
      <div ref={fontMenuRef} className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            setIsFontMenuOpen((prev) => {
              const next = !prev;
              if (next) {
                setIsStyleMenuOpen(false);
                setIsAlignMenuOpen(false);
              }
              return next;
            })
          }
          data-testid="toolbar-font-dropdown"
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer min-w-[95px] justify-between"
          title="Font family"
          aria-label="Font family menu"
          aria-expanded={isFontMenuOpen}
        >
          <span className="truncate">
            {FONT_FAMILIES.find((f) => f.value === fontFamily)?.label.split(' ')[0] || 'Inter'}
          </span>
          <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0" />
        </button>

        {isFontMenuOpen && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1 w-48 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
          >
            {FONT_FAMILIES.map((f) => (
              <button
                key={f.value}
                type="button"
                role="menuitem"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFontFamily(f.value)}
                style={{ fontFamily: f.value }}
                className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer ${
                  fontFamily === f.value ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 4: Font Size Controls */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleDecreaseFontSize}
          disabled={fontSize <= FONT_SIZES[0]}
          className="w-5 h-6 flex items-center justify-center rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-30 disabled:hover:bg-transparent text-xs font-semibold cursor-pointer"
          title="Decrease font size"
          aria-label="Decrease font size"
        >
          -
        </button>
        <span
          data-testid="toolbar-font-size"
          className="w-7 text-center text-xs font-medium text-[var(--text-primary)]"
        >
          {fontSize}
        </span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleIncreaseFontSize}
          disabled={fontSize >= FONT_SIZES[FONT_SIZES.length - 1]}
          className="w-5 h-6 flex items-center justify-center rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-30 disabled:hover:bg-transparent text-xs font-semibold cursor-pointer"
          title="Increase font size"
          aria-label="Increase font size"
        >
          +
        </button>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 5: Inline Formatting */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('bold')}
          data-testid="toolbar-bold-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isBold
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-bold'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Bold (Ctrl+B)"
          aria-label="Bold"
          aria-pressed={isBold}
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('italic')}
          data-testid="toolbar-italic-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isItalic
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Italic (Ctrl+I)"
          aria-label="Italic"
          aria-pressed={isItalic}
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('underline')}
          data-testid="toolbar-underline-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isUnderline
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Underline (Ctrl+U)"
          aria-label="Underline"
          aria-pressed={isUnderline}
        >
          <Underline size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('strikethrough')}
          data-testid="toolbar-strikethrough-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isStrikethrough
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Strikethrough"
          aria-label="Strikethrough"
          aria-pressed={isStrikethrough}
        >
          <Strikethrough size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('code')}
          data-testid="toolbar-inline-code-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isCode
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Inline Code"
          aria-label="Inline Code"
          aria-pressed={isCode}
        >
          <Code size={14} />
        </button>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 6: Alignment */}
      <div ref={alignMenuRef} className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            setIsAlignMenuOpen((prev) => {
              const next = !prev;
              if (next) {
                setIsStyleMenuOpen(false);
                setIsFontMenuOpen(false);
                setIsPageSizeMenuOpen(false);
              }
              return next;
            })
          }
          data-testid="toolbar-align-dropdown"
          className="flex items-center gap-0.5 p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
          title="Text Alignment"
          aria-label="Text Alignment"
          aria-expanded={isAlignMenuOpen}
        >
          <AlignLeft size={14} />
          <ChevronDown size={11} className="text-[var(--text-muted)]" />
        </button>

        {isAlignMenuOpen && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1 flex bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl p-1 z-50 gap-0.5"
          >
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatAlignment('left')}
              className="p-1.5 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] cursor-pointer"
              title="Align Left"
              aria-label="Align Left"
            >
              <AlignLeft size={14} />
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatAlignment('center')}
              className="p-1.5 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] cursor-pointer"
              title="Align Center"
              aria-label="Align Center"
            >
              <AlignCenter size={14} />
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatAlignment('right')}
              className="p-1.5 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] cursor-pointer"
              title="Align Right"
              aria-label="Align Right"
            >
              <AlignRight size={14} />
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => formatAlignment('justify')}
              className="p-1.5 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] cursor-pointer"
              title="Justify"
              aria-label="Justify"
            >
              <AlignJustify size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 7: Lists & Indentation */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleBulletList}
          data-testid="toolbar-bullet-list-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            blockType === 'bullet' ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold' : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Bulleted List"
          aria-label="Bulleted List"
          aria-pressed={blockType === 'bullet'}
        >
          <List size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleNumberedList}
          data-testid="toolbar-ordered-list-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            blockType === 'number' ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold' : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Numbered List"
          aria-label="Numbered List"
          aria-pressed={blockType === 'number'}
        >
          <ListOrdered size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.dispatchCommand(OUTDENT_CONTENT_COMMAND, undefined);
            editor.focus();
          }}
          data-testid="toolbar-outdent-btn"
          className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
          title="Decrease indent"
          aria-label="Decrease indent"
        >
          <Outdent size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.dispatchCommand(INDENT_CONTENT_COMMAND, undefined);
            editor.focus();
          }}
          data-testid="toolbar-indent-btn"
          className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
          title="Increase indent"
          aria-label="Increase indent"
        >
          <Indent size={14} />
        </button>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 8: Link Insertion */}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={insertLink}
        data-testid="toolbar-link-btn"
        className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
        title="Insert link"
        aria-label="Insert link"
      >
        <Link size={14} />
      </button>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 9: Layout Mode Toggle & Page Size */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setLayoutMode(layoutMode === 'paginated' ? 'continuous' : 'paginated');
          }}
          data-testid="toolbar-layout-mode-toggle"
          className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors cursor-pointer ${
            layoutMode === 'paginated'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
              : 'text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)]'
          }`}
          title={
            layoutMode === 'paginated'
              ? 'Switch to Continuous (Pageless) mode'
              : 'Switch to Paginated mode'
          }
          aria-label="Toggle layout mode"
          aria-pressed={layoutMode === 'paginated'}
        >
          {layoutMode === 'paginated' ? (
            <BookOpen size={13} className="text-[var(--accent-primary)]" />
          ) : (
            <FileText size={13} />
          )}
          <span>{layoutMode === 'paginated' ? 'Paginated' : 'Continuous'}</span>
        </button>

        {layoutMode === 'paginated' && (
          <div ref={pageSizeMenuRef} className="relative z-40">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                setIsPageSizeMenuOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setIsStyleMenuOpen(false);
                    setIsFontMenuOpen(false);
                    setIsAlignMenuOpen(false);
                  }
                  return next;
                })
              }
              data-testid="toolbar-page-size-dropdown"
              className="flex items-center gap-1 px-1.5 py-1 rounded text-xs text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Page Size"
              aria-label="Page size menu"
              aria-expanded={isPageSizeMenuOpen}
            >
              <span className="font-mono text-[11px]">{pageSize}</span>
              <ChevronDown size={11} className="text-[var(--text-muted)]" />
            </button>

            {isPageSizeMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 w-44 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
              >
                {(Object.keys(PAGE_CONFIGS) as PageSizeName[]).map((sizeKey) => {
                  const cfg = PAGE_CONFIGS[sizeKey];
                  const isSelected = pageSize === sizeKey;
                  return (
                    <button
                      key={sizeKey}
                      type="button"
                      role="menuitem"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setPageSize(sizeKey);
                        setIsPageSizeMenuOpen(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer flex justify-between items-center ${
                        isSelected
                          ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      <span>{cfg.label}</span>
                      {isSelected && <span className="text-[10px] text-[var(--accent-primary)]">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
