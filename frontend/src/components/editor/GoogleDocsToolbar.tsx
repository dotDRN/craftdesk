import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $isElementNode,
  $isTextNode,
  $getRoot,
  $createTextNode,
  $nodesOfType,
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
  KEY_DOWN_COMMAND,
} from 'lexical';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
  type HeadingTagType,
} from '@lexical/rich-text';
import {
  $isListNode,
  ListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { $createCodeNode, $isCodeNode } from '@lexical/code';
import { $isLinkNode, $createLinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link';
import { INSERT_HORIZONTAL_RULE_COMMAND } from '@lexical/react/LexicalHorizontalRuleNode';
import { INSERT_TABLE_COMMAND } from '@lexical/table';
import {
  $setBlocksType,
  $patchStyleText,
  $getSelectionStyleValueForProperty,
} from '@lexical/selection';
import { $getNearestNodeOfType, $findMatchingParent } from '@lexical/utils';
import {
  RotateCcw,
  RotateCw,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Subscript,
  Superscript,
  Highlighter,
  Baseline,
  RemoveFormatting,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  ListChecks,
  Indent,
  Outdent,
  Link,
  ChevronDown,
  BookOpen,
  FileText,
  MoveVertical,
  Plus,
  Table,
  Image as ImageIcon,
  MessageSquareWarning,
  Minus,
  Scissors,
  Bookmark,
  MessageSquareQuote,
  ListTree,
  Search,
} from 'lucide-react';
import { useUIStore } from '../../stores/useUIStore';
import { PAGE_CONFIGS } from '../../core/layout/pageConfig';
import type { PageSizeName } from '../../core/layout/pageConfig';
import { ColorPickerPopover } from './ColorPickerPopover';
import { LinkPopover, slugifyHeading, type AnchorTargetOption } from './LinkPopover';
import { TableGridPicker } from './TableGridPicker';
import { INSERT_CALLOUT_COMMAND } from './nodes/CalloutNode';
import { INSERT_PAGE_BREAK_COMMAND } from './nodes/PageBreakNode';
import { INSERT_IMAGE_COMMAND } from './nodes/ImageNode';
import { BookmarkNode, INSERT_BOOKMARK_COMMAND, slugifyBookmarkId } from './nodes/BookmarkNode';
import { INSERT_FOOTNOTE_COMMAND } from './nodes/FootnoteRefNode';
import { INSERT_TOC_COMMAND } from './nodes/TableOfContentsNode';
import { saveWorkspaceImageAsset } from '../../core/filesystem/WorkspaceAssetManager';
import type { CalloutType } from '../../features/formats/CanonicalDocument';

type ToolbarMenuId =
  | 'style'
  | 'font'
  | 'align'
  | 'pageSize'
  | 'lineSpacing'
  | 'textColor'
  | 'highlightColor'
  | 'link'
  | 'insert';

const BLOCK_LABELS: Record<string, string> = {
  paragraph: 'Normal text',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  h4: 'Heading 4',
  h5: 'Heading 5',
  h6: 'Heading 6',
  quote: 'Quote',
  code: 'Code block',
  codeblock: 'Code block',
  bullet: 'Bulleted list',
  number: 'Numbered list',
  check: 'Checklist',
};

const FONT_FAMILIES = [
  { label: 'Inter (Sans)', value: 'Inter, system-ui, sans-serif' },
  { label: 'Georgia (Serif)', value: 'Georgia, serif' },
  { label: 'Garamond (Serif)', value: 'Garamond, serif' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
];

const FONT_SIZES = [10, 11, 12, 14, 18, 24];

const LINE_SPACINGS = [
  { label: 'Single (1.0)', value: 1.0 },
  { label: '1.15', value: 1.15 },
  { label: '1.5', value: 1.5 },
  { label: 'Double (2.0)', value: 2.0 },
];

export const GoogleDocsToolbar: React.FC = () => {
  const [editor] = useLexicalComposerContext();

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [isCode, setIsCode] = useState(false);
  const [isSubscript, setIsSubscript] = useState(false);
  const [isSuperscript, setIsSuperscript] = useState(false);
  const [isHighlight, setIsHighlight] = useState(false);
  const [textColor, setTextColor] = useState<string>('');
  const [highlightColor, setHighlightColor] = useState<string>('');
  const [blockType, setBlockType] = useState('paragraph');
  const [fontFamily, setFontFamily] = useState('Inter, system-ui, sans-serif');
  const [fontSize, setFontSize] = useState(11);
  const [lineSpacing, setLineSpacing] = useState<number>(1.5);

  const [openMenu, setOpenMenu] = useState<ToolbarMenuId | null>(null);
  const [linkPopoverData, setLinkPopoverData] = useState<{
    url: string;
    text: string;
    hasExistingLink: boolean;
    anchors: AnchorTargetOption[];
  }>({ url: '', text: '', hasExistingLink: false, anchors: [] });

  const toolbarRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [showImageUrlBox, setShowImageUrlBox] = useState(false);
  const [bookmarkLabelInput, setBookmarkLabelInput] = useState('');
  const [showBookmarkBox, setShowBookmarkBox] = useState(false);

  const layoutMode = useUIStore((s) => s.layoutMode);
  const setLayoutMode = useUIStore((s) => s.setLayoutMode);
  const pageSize = useUIStore((s) => s.pageSize);
  const setPageSize = useUIStore((s) => s.setPageSize);

  const toggleMenu = (menu: ToolbarMenuId) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  // Close menus when clicking outside toolbar or pressing Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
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
      setIsSubscript(selection.hasFormat('subscript'));
      setIsSuperscript(selection.hasFormat('superscript'));
      setIsHighlight(selection.hasFormat('highlight'));

      const selColor = $getSelectionStyleValueForProperty(selection, 'color', '');
      const selBg = $getSelectionStyleValueForProperty(selection, 'background-color', '');
      const selFamily = $getSelectionStyleValueForProperty(
        selection,
        'font-family',
        'Inter, system-ui, sans-serif',
      );
      const selSize = $getSelectionStyleValueForProperty(selection, 'font-size', '11pt');

      setTextColor(selColor);
      setHighlightColor(selBg);
      if (selFamily) setFontFamily(selFamily);
      const sizeMatch = /^(\d+)/.exec(selSize);
      if (sizeMatch) {
        const parsed = parseInt(sizeMatch[1], 10);
        if (FONT_SIZES.includes(parsed)) setFontSize(parsed);
      }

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

      if ($isElementNode(element) && typeof element.getStyle === 'function') {
        const lhMatch = /line-height\s*:\s*([0-9.]+)/i.exec(element.getStyle());
        if (lhMatch) {
          const parsedLh = parseFloat(lhMatch[1]);
          if (Number.isFinite(parsedLh)) setLineSpacing(parsedLh);
        }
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

  const clearFormatting = useCallback(() => {
    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        selection = $getRoot().selectEnd();
      }
      if (!$isRangeSelection(selection)) return;

      $patchStyleText(selection, {
        color: null,
        'background-color': null,
        'font-family': null,
        'font-size': null,
      });

      const formatList = [
        'bold',
        'italic',
        'underline',
        'strikethrough',
        'code',
        'subscript',
        'superscript',
        'highlight',
      ] as const;

      for (const fmt of formatList) {
        if (selection.hasFormat(fmt)) {
          selection.formatText(fmt);
        }
      }

      for (const node of selection.getNodes()) {
        if ($isTextNode(node)) {
          node.setFormat(0);
          node.setStyle('');
        }
      }
    });
    editor.focus();
  }, [editor]);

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

    const unregisterClearShortcut = editor.registerCommand(
      KEY_DOWN_COMMAND,
      (event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
          event.preventDefault();
          clearFormatting();
          return true;
        }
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
      unregisterClearShortcut();
      unregisterUpdate();
    };
  }, [editor, updateToolbar, clearFormatting]);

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
    setOpenMenu(null);
    if (blockType === 'bullet' || blockType === 'number' || blockType === 'check') {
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

  const formatHeading = (headingSize: HeadingTagType) => {
    setOpenMenu(null);
    if (blockType === 'bullet' || blockType === 'number' || blockType === 'check') {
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
    setOpenMenu(null);
    if (blockType === 'bullet' || blockType === 'number' || blockType === 'check') {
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
    setOpenMenu(null);
    if (blockType === 'bullet' || blockType === 'number' || blockType === 'check') {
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

  const handleCheckList = () => {
    if (blockType === 'check') {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
    } else {
      editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined);
    }
    editor.focus();
  };

  const formatInline = (
    format:
      | 'bold'
      | 'italic'
      | 'underline'
      | 'strikethrough'
      | 'code'
      | 'subscript'
      | 'superscript',
  ) => {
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
    setOpenMenu(null);
    editor.focus();
  };

  const applyFontFamily = (family: string) => {
    setFontFamily(family);
    setOpenMenu(null);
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

  const applyTextColor = (color: string | null) => {
    setTextColor(color || '');
    setOpenMenu(null);
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $patchStyleText(selection, { color });
      }
    });
    editor.focus();
  };

  const applyHighlightColor = (color: string | null) => {
    setHighlightColor(color || '');
    setOpenMenu(null);
    editor.update(() => {
      const selection = getOrInitSelection();
      if ($isRangeSelection(selection)) {
        $patchStyleText(selection, { 'background-color': color });
        if (color && !selection.hasFormat('highlight')) {
          selection.formatText('highlight');
        } else if (!color && selection.hasFormat('highlight')) {
          selection.formatText('highlight');
        }
      }
    });
    editor.focus();
  };

  const applyLineSpacing = (lh: number) => {
    setLineSpacing(lh);
    setOpenMenu(null);
    editor.update(() => {
      const selection = getOrInitSelection();
      if (!$isRangeSelection(selection)) return;
      const topBlocks = new Set(
        selection
          .getNodes()
          .map((n) => n.getTopLevelElement())
          .filter(Boolean),
      );
      for (const blk of topBlocks) {
        if (blk && $isElementNode(blk) && typeof blk.setStyle === 'function') {
          blk.setStyle(`line-height: ${lh};`);
        }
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

  const openLinkPopover = () => {
    if (openMenu === 'link') {
      setOpenMenu(null);
      return;
    }

    editor.getEditorState().read(() => {
      const selection = $getSelection();
      let currentUrl = '';
      let currentText = '';
      let hasExistingLink = false;

      if ($isRangeSelection(selection)) {
        currentText = selection.getTextContent();
        const anchorNode = selection.anchor.getNode();
        const linkParent = $findMatchingParent(anchorNode, $isLinkNode);
        if (linkParent) {
          currentUrl = linkParent.getURL();
          if (!currentText) currentText = linkParent.getTextContent();
          hasExistingLink = true;
        }
      }

      const anchors: AnchorTargetOption[] = [];
      const seenIds = new Set<string>();
      for (const bm of $nodesOfType(BookmarkNode)) {
        const id = bm.getBookmarkId();
        if (!seenIds.has(id)) {
          seenIds.add(id);
          anchors.push({ id, label: bm.getLabel(), kind: 'bookmark' });
        }
      }
      for (const child of $getRoot().getChildren()) {
        if ($isHeadingNode(child)) {
          const label = child.getTextContent().trim();
          if (label) {
            const slug = slugifyHeading(label);
            if (!seenIds.has(slug)) {
              seenIds.add(slug);
              anchors.push({ id: slug, label, kind: 'heading' });
            }
          }
        }
      }

      setLinkPopoverData({
        url: currentUrl,
        text: currentText,
        hasExistingLink,
        anchors,
      });
    });

    setOpenMenu('link');
  };

  const handleApplyLink = (url: string, text?: string) => {
    setOpenMenu(null);
    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        selection = $getRoot().selectEnd();
      }
      if ($isRangeSelection(selection)) {
        const anchorNode = selection.anchor.getNode();
        const existingLink = $findMatchingParent(anchorNode, $isLinkNode);
        if (existingLink) {
          existingLink.setURL(url);
        } else if (selection.isCollapsed()) {
          const linkNode = $createLinkNode(url);
          linkNode.append($createTextNode(text || url));
          selection.insertNodes([linkNode]);
        } else {
          editor.dispatchCommand(TOGGLE_LINK_COMMAND, url);
        }
      }
    });
    editor.focus();
  };

  const handleRemoveLink = () => {
    setOpenMenu(null);
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
    editor.focus();
  };

  const handleInsertTable = (rows: number, columns: number) => {
    setOpenMenu(null);
    editor.update(() => {
      getOrInitSelection();
    });
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {
      columns: String(columns),
      rows: String(rows),
      includeHeaders: true,
    });
    editor.focus();
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOpenMenu(null);
    const asset = await saveWorkspaceImageAsset(file);
    editor.dispatchCommand(INSERT_IMAGE_COMMAND, {
      src: asset.src,
      alt: asset.alt,
    });
    editor.focus();
  };

  const handleInsertImageUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const url = imageUrlInput.trim();
    if (!url) return;
    setImageUrlInput('');
    setShowImageUrlBox(false);
    setOpenMenu(null);
    editor.dispatchCommand(INSERT_IMAGE_COMMAND, {
      src: url,
      alt: 'Image',
    });
    editor.focus();
  };

  const handleInsertCallout = (calloutType: CalloutType) => {
    setOpenMenu(null);
    editor.dispatchCommand(INSERT_CALLOUT_COMMAND, calloutType);
    editor.focus();
  };

  const handleInsertBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = bookmarkLabelInput.trim() || `Bookmark ${Date.now().toString(36).slice(-4)}`;
    setBookmarkLabelInput('');
    setShowBookmarkBox(false);
    setOpenMenu(null);
    editor.dispatchCommand(INSERT_BOOKMARK_COMMAND, {
      id: slugifyBookmarkId(raw),
      label: raw,
    });
    editor.focus();
  };

  return (
    <div
      ref={toolbarRef}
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

      {/* Group 2: Block Styles Dropdown (Paragraph, H1-H6, Quote, Code) */}
      <div className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggleMenu('style')}
          data-testid="toolbar-style-dropdown"
          className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer min-w-[105px] justify-between"
          title="Styles"
          aria-label="Styles menu"
          aria-expanded={openMenu === 'style'}
        >
          <span className="truncate">{BLOCK_LABELS[blockType] || 'Normal text'}</span>
          <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0" />
        </button>

        {openMenu === 'style' && (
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
                blockType === 'paragraph'
                  ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              Normal text
            </button>
            {(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as HeadingTagType[]).map((tag, idx) => {
              const sizeCls =
                idx === 0
                  ? 'font-bold text-base'
                  : idx === 1
                    ? 'font-bold text-sm'
                    : idx === 2
                      ? 'font-bold text-xs'
                      : idx === 3
                        ? 'font-semibold text-xs'
                        : 'font-medium text-[11px]';
              return (
                <button
                  key={tag}
                  type="button"
                  role="menuitem"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => formatHeading(tag)}
                  className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer ${sizeCls} ${
                    blockType === tag
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  Heading {idx + 1}
                </button>
              );
            })}
            <div className="h-px bg-[var(--border-subtle)] my-1" />
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={formatQuote}
              className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer italic ${
                blockType === 'quote'
                  ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)]'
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
      <div className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggleMenu('font')}
          data-testid="toolbar-font-dropdown"
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer min-w-[95px] justify-between"
          title="Font family"
          aria-label="Font family menu"
          aria-expanded={openMenu === 'font'}
        >
          <span className="truncate">
            {FONT_FAMILIES.find((f) => f.value === fontFamily)?.label.split(' ')[0] || 'Inter'}
          </span>
          <ChevronDown size={12} className="text-[var(--text-muted)] shrink-0" />
        </button>

        {openMenu === 'font' && (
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
                  fontFamily === f.value
                    ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                    : 'text-[var(--text-primary)]'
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

      {/* Group 5: Inline Formatting & Colors */}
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
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('subscript')}
          data-testid="toolbar-subscript-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isSubscript
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Subscript"
          aria-label="Subscript"
          aria-pressed={isSubscript}
        >
          <Subscript size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatInline('superscript')}
          data-testid="toolbar-superscript-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            isSuperscript
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Superscript"
          aria-label="Superscript"
          aria-pressed={isSuperscript}
        >
          <Superscript size={14} />
        </button>

        {/* Text Color */}
        <div className="relative z-40">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMenu('textColor')}
            data-testid="toolbar-text-color-btn"
            className={`p-1.5 rounded transition-colors cursor-pointer flex items-center ${
              textColor
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
            }`}
            title="Text color"
            aria-label="Text color"
            aria-expanded={openMenu === 'textColor'}
          >
            <Baseline
              size={14}
              style={textColor ? { borderBottom: `2px solid ${textColor}` } : undefined}
            />
          </button>
          {openMenu === 'textColor' && (
            <ColorPickerPopover
              mode="text"
              activeColor={textColor}
              onSelectColor={applyTextColor}
            />
          )}
        </div>

        {/* Highlight Color */}
        <div className="relative z-40">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMenu('highlightColor')}
            data-testid="toolbar-highlight-color-btn"
            className={`p-1.5 rounded transition-colors cursor-pointer flex items-center ${
              isHighlight || highlightColor
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
            }`}
            title="Highlight color"
            aria-label="Highlight color"
            aria-expanded={openMenu === 'highlightColor'}
          >
            <Highlighter
              size={14}
              style={
                highlightColor
                  ? { borderBottom: `2px solid ${highlightColor}` }
                  : undefined
              }
            />
          </button>
          {openMenu === 'highlightColor' && (
            <ColorPickerPopover
              mode="highlight"
              activeColor={highlightColor}
              onSelectColor={applyHighlightColor}
            />
          )}
        </div>

        {/* Clear Formatting */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={clearFormatting}
          data-testid="toolbar-clear-format-btn"
          className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
          title="Clear formatting (Ctrl+\)"
          aria-label="Clear formatting"
        >
          <RemoveFormatting size={14} />
        </button>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 6: Alignment & Line Spacing */}
      <div className="flex items-center gap-0.5">
        <div className="relative z-40">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMenu('align')}
            data-testid="toolbar-align-dropdown"
            className="flex items-center gap-0.5 p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
            title="Text Alignment"
            aria-label="Text Alignment"
            aria-expanded={openMenu === 'align'}
          >
            <AlignLeft size={14} />
            <ChevronDown size={11} className="text-[var(--text-muted)]" />
          </button>

          {openMenu === 'align' && (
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

        {/* Line Spacing Dropdown */}
        <div className="relative z-40">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMenu('lineSpacing')}
            data-testid="toolbar-line-spacing-dropdown"
            className="flex items-center gap-0.5 p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
            title={`Line spacing (${lineSpacing})`}
            aria-label="Line spacing"
            aria-expanded={openMenu === 'lineSpacing'}
          >
            <MoveVertical size={13} />
            <ChevronDown size={11} className="text-[var(--text-muted)]" />
          </button>

          {openMenu === 'lineSpacing' && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1 w-36 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
            >
              {LINE_SPACINGS.map((ls) => (
                <button
                  key={ls.value}
                  type="button"
                  role="menuitem"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyLineSpacing(ls.value)}
                  className={`w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer flex justify-between items-center ${
                    lineSpacing === ls.value
                      ? 'bg-[var(--accent-subtle)] font-semibold text-[var(--accent-text)]'
                      : 'text-[var(--text-primary)]'
                  }`}
                >
                  <span>{ls.label}</span>
                  {lineSpacing === ls.value && (
                    <span className="text-[10px] text-[var(--accent-primary)]">✓</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Group 7: Lists, Checklists & Indentation */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleCheckList}
          data-testid="toolbar-checklist-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            blockType === 'check'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Checklist"
          aria-label="Checklist"
          aria-pressed={blockType === 'check'}
        >
          <ListChecks size={14} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleBulletList}
          data-testid="toolbar-bullet-list-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            blockType === 'bullet'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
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
            blockType === 'number'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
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

      {/* Group 8: Link Insertion & + Insert Menu */}
      <div className="relative z-40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openLinkPopover}
          data-testid="toolbar-link-btn"
          className={`p-1.5 rounded transition-colors cursor-pointer ${
            openMenu === 'link'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Insert link"
          aria-label="Insert link"
          aria-expanded={openMenu === 'link'}
        >
          <Link size={14} />
        </button>

        {openMenu === 'link' && (
          <LinkPopover
            initialUrl={linkPopoverData.url}
            initialText={linkPopoverData.text}
            hasExistingLink={linkPopoverData.hasExistingLink}
            anchors={linkPopoverData.anchors}
            onApply={handleApplyLink}
            onRemove={handleRemoveLink}
            onClose={() => setOpenMenu(null)}
          />
        )}
      </div>

      {/* + Insert Rich Blocks Menu */}
      <div className="relative z-40">
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageFileSelected}
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setShowImageUrlBox(false);
            setShowBookmarkBox(false);
            toggleMenu('insert');
          }}
          data-testid="toolbar-insert-dropdown"
          className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors cursor-pointer ${
            openMenu === 'insert'
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
              : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]'
          }`}
          title="Insert blocks (Table, Image, Callout, Divider, Page Break)"
          aria-label="Insert menu"
          aria-expanded={openMenu === 'insert'}
        >
          <Plus size={13} />
          <span>Insert</span>
          <ChevronDown size={11} className="text-[var(--text-muted)]" />
        </button>

        {openMenu === 'insert' && (
          <div
            role="menu"
            data-testid="insert-menu-popover"
            className="absolute left-0 top-full mt-1 w-64 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-2xl py-1.5 z-50 text-xs"
          >
            <div className="px-2 pb-1.5 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-1.5 px-1 pt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <Table size={12} className="text-[var(--accent-primary)]" />
                <span>Table</span>
              </div>
              <TableGridPicker onSelectDimensions={handleInsertTable} />
            </div>

            <div className="py-1 border-b border-[var(--border-subtle)]">
              <button
                type="button"
                role="menuitem"
                data-testid="insert-image-file-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => imageInputRef.current?.click()}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <ImageIcon size={13} className="text-[var(--text-muted)]" />
                <span>Image from Computer...</span>
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="insert-image-url-toggle"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowImageUrlBox((prev) => !prev)}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <Link size={13} className="text-[var(--text-muted)]" />
                <span>Image by URL...</span>
              </button>
              {showImageUrlBox && (
                <form onSubmit={handleInsertImageUrl} className="px-3 py-1.5 flex gap-1">
                  <input
                    type="url"
                    value={imageUrlInput}
                    onChange={(e) => setImageUrlInput(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded bg-[var(--accent-primary)] text-white text-[11px] cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}
              <button
                type="button"
                role="menuitem"
                data-testid="insert-checklist-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null);
                  editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined);
                  editor.focus();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <ListChecks size={13} className="text-[var(--text-muted)]" />
                <span>Checklist</span>
              </button>
            </div>

            <div className="py-1 border-b border-[var(--border-subtle)]">
              <div className="px-3 py-1 text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
                Callout Box
              </div>
              <div className="grid grid-cols-3 gap-1 px-2.5 pb-1">
                {(['note', 'tip', 'important', 'warning', 'caution'] as CalloutType[]).map((cType) => (
                  <button
                    key={cType}
                    type="button"
                    role="menuitem"
                    data-testid={`insert-callout-${cType}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleInsertCallout(cType)}
                    className="px-2 py-1 rounded border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] capitalize text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <MessageSquareWarning size={10} />
                    <span>{cType}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                role="menuitem"
                data-testid="insert-hr-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null);
                  editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined);
                  editor.focus();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <Minus size={13} className="text-[var(--text-muted)]" />
                <span>Horizontal Divider</span>
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="insert-page-break-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null);
                  editor.dispatchCommand(INSERT_PAGE_BREAK_COMMAND, undefined);
                  editor.focus();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <Scissors size={13} className="text-[var(--text-muted)]" />
                <span>Page Break</span>
              </button>
              <div className="h-px bg-[var(--border-subtle)] my-1" />
              <button
                type="button"
                role="menuitem"
                data-testid="insert-bookmark-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setShowBookmarkBox((prev) => !prev)}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <Bookmark size={13} className="text-[var(--accent-primary)]" />
                <span>Bookmark...</span>
              </button>
              {showBookmarkBox && (
                <form onSubmit={handleInsertBookmark} className="px-3 py-1.5 flex gap-1">
                  <input
                    type="text"
                    data-testid="insert-bookmark-input"
                    value={bookmarkLabelInput}
                    onChange={(e) => setBookmarkLabelInput(e.target.value)}
                    placeholder="Bookmark label..."
                    className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                  <button
                    type="submit"
                    data-testid="insert-bookmark-confirm-btn"
                    className="px-2 py-1 rounded bg-[var(--accent-primary)] text-white text-[11px] cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}
              <button
                type="button"
                role="menuitem"
                data-testid="insert-footnote-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null);
                  editor.dispatchCommand(INSERT_FOOTNOTE_COMMAND, {});
                  editor.focus();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <MessageSquareQuote size={13} className="text-[var(--text-muted)]" />
                <span>Footnote</span>
              </button>
              <button
                type="button"
                role="menuitem"
                data-testid="insert-toc-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu(null);
                  editor.dispatchCommand(INSERT_TOC_COMMAND, 6);
                  editor.focus();
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-2 cursor-pointer"
              >
                <ListTree size={13} className="text-[var(--text-muted)]" />
                <span>Table of Contents</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="h-4 w-px bg-[var(--border-subtle)] mx-1 shrink-0" />

      {/* Find & Replace trigger */}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => window.dispatchEvent(new CustomEvent('writing-studio:open-find'))}
        data-testid="toolbar-find-btn"
        className="p-1.5 rounded text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
        title="Find and Replace (Ctrl+F)"
        aria-label="Find and Replace"
      >
        <Search size={14} />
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
          <div className="relative z-40">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu('pageSize')}
              data-testid="toolbar-page-size-dropdown"
              className="flex items-center gap-1 px-1.5 py-1 rounded text-xs text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Page Size"
              aria-label="Page size menu"
              aria-expanded={openMenu === 'pageSize'}
            >
              <span className="font-mono text-[11px]">{pageSize}</span>
              <ChevronDown size={11} className="text-[var(--text-muted)]" />
            </button>

            {openMenu === 'pageSize' && (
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
                        setOpenMenu(null);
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
