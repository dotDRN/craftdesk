import React, { useEffect, useState, useCallback } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isRangeSelection,
  $isElementNode,
  SELECTION_CHANGE_COMMAND,
  COMMAND_PRIORITY_LOW,
  type ElementFormatType,
} from 'lexical';
import {
  $getTableCellNodeFromLexicalNode,
  $getTableNodeFromLexicalNodeOrThrow,
  $getTableColumnIndexFromTableCellNode,
  $insertTableRowAtSelection,
  $insertTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $deleteTableColumnAtSelection,
  $isTableRowNode,
  $isTableCellNode,
  TableCellHeaderStates,
} from '@lexical/table';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Columns,
  Rows,
  Trash2,
  Heading,
} from 'lucide-react';

export const TableActionPlugin: React.FC = () => {
  const [editor] = useLexicalComposerContext();
  const [tableRect, setTableRect] = useState<{ top: number; left: number } | null>(null);
  const [activeTableKey, setActiveTableKey] = useState<string | null>(null);

  const updateTableBar = useCallback(() => {
    editor.getEditorState().read(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) {
        setTableRect(null);
        setActiveTableKey(null);
        return;
      }

      const cellNode = $getTableCellNodeFromLexicalNode(selection.anchor.getNode());
      if (!cellNode) {
        setTableRect(null);
        setActiveTableKey(null);
        return;
      }

      try {
        const tableNode = $getTableNodeFromLexicalNodeOrThrow(cellNode);
        const key = tableNode.getKey();
        const domEl = editor.getElementByKey(key);
        if (!domEl) {
          setTableRect(null);
          return;
        }
        const rect = domEl.getBoundingClientRect();
        setActiveTableKey(key);
        setTableRect({
          top: Math.max(48, rect.top - 36),
          left: rect.left,
        });
      } catch {
        setTableRect(null);
        setActiveTableKey(null);
      }
    });
  }, [editor]);

  useEffect(() => {
    const unregisterSel = editor.registerCommand(
      SELECTION_CHANGE_COMMAND,
      () => {
        updateTableBar();
        return false;
      },
      COMMAND_PRIORITY_LOW,
    );
    const unregisterUpd = editor.registerUpdateListener(() => {
      updateTableBar();
    });
    window.addEventListener('scroll', updateTableBar, true);
    window.addEventListener('resize', updateTableBar);

    return () => {
      unregisterSel();
      unregisterUpd();
      window.removeEventListener('scroll', updateTableBar, true);
      window.removeEventListener('resize', updateTableBar);
    };
  }, [editor, updateTableBar]);

  if (!tableRect || !activeTableKey) return null;

  const toggleHeaderRow = () => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const cell = $getTableCellNodeFromLexicalNode(selection.anchor.getNode());
      if (!cell) return;
      const table = $getTableNodeFromLexicalNodeOrThrow(cell);
      const firstRow = table.getFirstChild();
      if (!$isTableRowNode(firstRow)) return;
      const cells = firstRow.getChildren().filter($isTableCellNode);
      const anyHeader = cells.some(
        (c) => (c.getHeaderStyles() & TableCellHeaderStates.ROW) !== 0,
      );
      for (const c of cells) {
        c.setHeaderStyles(
          anyHeader ? TableCellHeaderStates.NO_STATUS : TableCellHeaderStates.ROW,
          TableCellHeaderStates.ROW,
        );
      }
    });
    editor.focus();
  };

  const alignColumn = (align: ElementFormatType) => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const cell = $getTableCellNodeFromLexicalNode(selection.anchor.getNode());
      if (!cell) return;
      const colIdx = $getTableColumnIndexFromTableCellNode(cell);
      const table = $getTableNodeFromLexicalNodeOrThrow(cell);
      for (const row of table.getChildren()) {
        if (!$isTableRowNode(row)) continue;
        const targetCell = row.getChildAtIndex(colIdx);
        if ($isTableCellNode(targetCell)) {
          for (const child of targetCell.getChildren()) {
            if ($isElementNode(child)) {
              child.setFormat(align);
            }
          }
        }
      }
    });
    editor.focus();
  };

  const deleteTable = () => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;
      const cell = $getTableCellNodeFromLexicalNode(selection.anchor.getNode());
      if (!cell) return;
      const table = $getTableNodeFromLexicalNodeOrThrow(cell);
      table.remove();
    });
    setTableRect(null);
    setActiveTableKey(null);
    editor.focus();
  };

  return (
    <div
      data-testid="table-floating-bar"
      style={{ top: `${tableRect.top}px`, left: `${tableRect.left}px` }}
      className="fixed z-40 flex items-center gap-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl px-1.5 py-1 text-[11px] text-[var(--text-primary)] no-print"
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $insertTableRowAtSelection(false))}
        className="px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-1 cursor-pointer"
        title="Insert row above"
      >
        <Rows size={12} />
        <span>+Row↑</span>
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $insertTableRowAtSelection(true))}
        className="px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer"
        title="Insert row below"
      >
        +Row↓
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $deleteTableRowAtSelection())}
        className="px-1.5 py-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
        title="Delete row"
      >
        -Row
      </button>

      <div className="w-px h-3.5 bg-[var(--border-subtle)] mx-0.5" />

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $insertTableColumnAtSelection(false))}
        className="px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-1 cursor-pointer"
        title="Insert column left"
      >
        <Columns size={12} />
        <span>+Col←</span>
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $insertTableColumnAtSelection(true))}
        className="px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer"
        title="Insert column right"
      >
        +Col→
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.update(() => $deleteTableColumnAtSelection())}
        className="px-1.5 py-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
        title="Delete column"
      >
        -Col
      </button>

      <div className="w-px h-3.5 bg-[var(--border-subtle)] mx-0.5" />

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignColumn('left')}
        className="p-1 rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
        title="Align column left"
      >
        <AlignLeft size={12} />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignColumn('center')}
        className="p-1 rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
        title="Align column center"
      >
        <AlignCenter size={12} />
      </button>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => alignColumn('right')}
        className="p-1 rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
        title="Align column right"
      >
        <AlignRight size={12} />
      </button>

      <div className="w-px h-3.5 bg-[var(--border-subtle)] mx-0.5" />

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={toggleHeaderRow}
        className="px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] flex items-center gap-1 cursor-pointer"
        title="Toggle header row"
      >
        <Heading size={12} />
        <span>Hdr</span>
      </button>

      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={deleteTable}
        className="p-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
        title="Delete table"
        aria-label="Delete table"
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
};
