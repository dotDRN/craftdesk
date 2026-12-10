import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  FORMAT_ELEMENT_COMMAND,
  FORMAT_TEXT_COMMAND,
  INDENT_CONTENT_COMMAND,
  OUTDENT_CONTENT_COMMAND,
  REDO_COMMAND,
  SELECT_ALL_COMMAND,
  UNDO_COMMAND,
  type TextFormatType,
} from 'lexical';
import { $createHeadingNode, $createQuoteNode, type HeadingTagType } from '@lexical/rich-text';
import { $createCodeNode } from '@lexical/code';
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
} from '@lexical/list';
import { $patchStyleText, $setBlocksType } from '@lexical/selection';
import { INSERT_HORIZONTAL_RULE_COMMAND } from '@lexical/react/LexicalHorizontalRuleNode';
import { INSERT_TABLE_COMMAND } from '@lexical/table';
import { useProposalStore } from '../../stores/useProposalStore';
import { INSERT_CALLOUT_COMMAND } from '../../components/editor/nodes/CalloutNode';
import { INSERT_PAGE_BREAK_COMMAND } from '../../components/editor/nodes/PageBreakNode';
import { INSERT_BOOKMARK_COMMAND, slugifyBookmarkId } from '../../components/editor/nodes/BookmarkNode';
import { INSERT_FOOTNOTE_COMMAND } from '../../components/editor/nodes/FootnoteRefNode';
import { INSERT_TOC_COMMAND } from '../../components/editor/nodes/TableOfContentsNode';
import { MarkdownFormatAdapter } from '../../features/formats/adapters/MarkdownFormatAdapter';
import { canonicalToLexical } from '../../features/editor/CanonicalLexicalConverter';
import type { CalloutType } from '../../features/formats/CanonicalDocument';

function getActiveEditor() {
  return useProposalStore.getState().activeEditor;
}

export function runEditorUndo(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(UNDO_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorRedo(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(REDO_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorSelectAll(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.focus();
  editor.dispatchCommand(SELECT_ALL_COMMAND, new KeyboardEvent('keydown', { key: 'a' }));
  return true;
}

export async function runEditorCopy(cut = false): Promise<boolean> {
  const editor = getActiveEditor();
  if (!editor) return false;
  let selectedText = '';
  editor.getEditorState().read(() => {
    const selection = $getSelection();
    if ($isRangeSelection(selection)) {
      selectedText = selection.getTextContent();
    }
  });
  if (selectedText && navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(selectedText);
  }
  if (cut) {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection) && !selection.isCollapsed()) {
        selection.removeText();
      }
    });
  }
  editor.focus();
  return true;
}

export async function runEditorPaste(plainTextOnly = false): Promise<boolean> {
  const editor = getActiveEditor();
  if (!editor || !navigator?.clipboard?.readText) return false;
  const text = await navigator.clipboard.readText();
  if (!text) return false;
  editor.update(() => {
    let selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      selection = $getRoot().selectEnd();
    }
    if ($isRangeSelection(selection)) {
      if (plainTextOnly) {
        selection.insertRawText(text);
      } else {
        selection.insertText(text);
      }
    }
  });
  editor.focus();
  return true;
}

export function insertPlainOrMarkdownIntoEditor(content: string, isMarkdown = true): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  if (!isMarkdown) {
    editor.update(() => {
      let selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        selection = $getRoot().selectEnd();
      }
      if ($isRangeSelection(selection)) {
        selection.insertText(content);
      }
    });
    editor.focus();
    return true;
  }

  void (async () => {
    const mdAdapter = new MarkdownFormatAdapter();
    const doc = await mdAdapter.import(content);
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        selection.insertText(content);
      } else {
        canonicalToLexical(editor, doc);
      }
    });
    editor.focus();
  })();
  return true;
}

export function runEditorInlineFormat(format: TextFormatType): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.update(() => {
    if (!$isRangeSelection($getSelection())) {
      $getRoot().selectEnd();
    }
  });
  editor.dispatchCommand(FORMAT_TEXT_COMMAND, format);
  editor.focus();
  return true;
}

export function runEditorBlockStyle(
  style: 'paragraph' | HeadingTagType | 'quote' | 'code',
): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.update(() => {
    let selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      selection = $getRoot().selectEnd();
    }
    if (!$isRangeSelection(selection)) return;
    if (style === 'paragraph') {
      $setBlocksType(selection, () => $createParagraphNode());
    } else if (style === 'quote') {
      $setBlocksType(selection, () => $createQuoteNode());
    } else if (style === 'code') {
      $setBlocksType(selection, () => $createCodeNode());
    } else {
      $setBlocksType(selection, () => $createHeadingNode(style));
    }
  });
  editor.focus();
  return true;
}

export function runEditorAlignment(alignment: 'left' | 'center' | 'right' | 'justify'): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(FORMAT_ELEMENT_COMMAND, alignment);
  editor.focus();
  return true;
}

export function runEditorList(kind: 'bullet' | 'number' | 'check'): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  if (kind === 'bullet') editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
  else if (kind === 'number') editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined);
  else editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorIndent(direction: 'indent' | 'outdent'): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(
    direction === 'indent' ? INDENT_CONTENT_COMMAND : OUTDENT_CONTENT_COMMAND,
    undefined,
  );
  editor.focus();
  return true;
}

export function runEditorLineSpacing(lineHeight: number): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.update(() => {
    let selection = $getSelection();
    if (!$isRangeSelection(selection)) {
      selection = $getRoot().selectEnd();
    }
    if (!$isRangeSelection(selection)) return;
    const topBlocks = new Set(
      selection
        .getNodes()
        .map((n) => n.getTopLevelElement())
        .filter(Boolean),
    );
    for (const blk of topBlocks) {
      if (blk && $isElementNode(blk) && typeof blk.setStyle === 'function') {
        blk.setStyle(`line-height: ${lineHeight};`);
      }
    }
  });
  editor.focus();
  return true;
}

export function runEditorClearFormatting(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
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
    const formats: TextFormatType[] = [
      'bold',
      'italic',
      'underline',
      'strikethrough',
      'code',
      'subscript',
      'superscript',
      'highlight',
    ];
    for (const fmt of formats) {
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
  return true;
}

export function runEditorInsertTable(rows = 3, columns = 3): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_TABLE_COMMAND, {
    rows: String(rows),
    columns: String(columns),
    includeHeaders: true,
  });
  editor.focus();
  return true;
}

export function runEditorInsertCallout(calloutType: CalloutType): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_CALLOUT_COMMAND, calloutType);
  editor.focus();
  return true;
}

export function runEditorInsertHorizontalRule(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorInsertPageBreak(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_PAGE_BREAK_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorInsertToc(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_TOC_COMMAND, undefined);
  editor.focus();
  return true;
}

export function runEditorInsertFootnote(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  editor.dispatchCommand(INSERT_FOOTNOTE_COMMAND, {});
  editor.focus();
  return true;
}

export function runEditorInsertBookmark(): boolean {
  const editor = getActiveEditor();
  if (!editor) return false;
  const label = `Bookmark ${Date.now().toString(36).slice(-4)}`;
  editor.dispatchCommand(INSERT_BOOKMARK_COMMAND, {
    id: slugifyBookmarkId(label),
    label,
  });
  editor.focus();
  return true;
}

export function triggerFindDialog(withReplace = false): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(withReplace ? 'writing-studio:open-replace' : 'writing-studio:open-find'),
  );
}
