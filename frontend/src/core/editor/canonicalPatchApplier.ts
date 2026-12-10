import {
  createEmptyDocument,
  extractNodeText,
  type CalloutType,
  type CanonicalDocument,
  type CanonicalNode,
  type ElementNode,
  type LinkInlineNode,
  type Mark,
} from '../../features/formats/CanonicalDocument';
import { MarkdownFormatAdapter } from '../../features/formats/adapters/MarkdownFormatAdapter';
import type { AIBlockType, AIEditorOperation } from './aiEditorOperationTypes';

const mdAdapter = new MarkdownFormatAdapter();

function parseBlockIndex(blockId: string, length: number): number {
  const m = /^b(\d+)$/i.exec((blockId || '').trim());
  if (!m) return -1;
  const idx = parseInt(m[1], 10);
  if (idx < 0 || idx >= length) return -1;
  return idx;
}

function getElementPlainText(node: CanonicalNode): string {
  return extractNodeText(node);
}

function cloneDoc(doc: CanonicalDocument): CanonicalDocument {
  return JSON.parse(JSON.stringify(doc)) as CanonicalDocument;
}

const FONT_STACK_MAP: Record<string, string> = {
  inter: 'Inter, system-ui, sans-serif',
  georgia: 'Georgia, serif',
  garamond: 'Garamond, serif',
  'jetbrains mono': '"JetBrains Mono", monospace',
};

function resolveFontStack(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return FONT_STACK_MAP[trimmed.toLowerCase()] || trimmed;
}

function applyTextStyleToChildren(
  nodes: CanonicalNode[],
  fontFamily?: string,
  fontSize?: string,
): CanonicalNode[] {
  return nodes.map((n) => {
    if (n.type === 'text') {
      const nextStyle = {
        ...(n.style || {}),
        ...(fontFamily ? { fontFamily } : {}),
        ...(fontSize ? { fontSize } : {}),
      };
      return Object.keys(nextStyle).length > 0 ? { ...n, style: nextStyle } : n;
    }
    if ('children' in n && Array.isArray(n.children)) {
      return {
        ...n,
        children: applyTextStyleToChildren(n.children, fontFamily, fontSize) as any,
      };
    }
    return n;
  });
}

function applyBlockFormatting(
  el: ElementNode,
  blockType?: AIBlockType | null,
  alignment?: ElementNode['align'] | null,
  calloutType?: CalloutType | null,
  indent?: number | null,
  lineHeight?: number | null,
  clearFormatting?: boolean | null,
  fontFamily?: string | null,
  fontSize?: string | null,
): ElementNode {
  const updated: ElementNode = cloneDoc({ type: 'document', children: [el] }).children[0];
  if (alignment) {
    updated.align = alignment;
  }
  if (typeof indent === 'number') {
    updated.indent = Math.max(0, Math.min(6, indent));
  }
  if (typeof lineHeight === 'number' && lineHeight > 0) {
    updated.lineHeight = lineHeight;
  }
  if (clearFormatting) {
    const stripMarks = (nodes: CanonicalNode[]): CanonicalNode[] =>
      nodes.map((n) => {
        if (n.type === 'text') {
          return { type: 'text', text: n.text };
        }
        if ('children' in n && Array.isArray(n.children)) {
          return { ...n, children: stripMarks(n.children) as any };
        }
        return n;
      });
    updated.children = stripMarks(updated.children || []);
  }
  const resolvedFont = resolveFontStack(fontFamily);
  const resolvedSize = fontSize?.trim() || undefined;
  if (resolvedFont || resolvedSize) {
    updated.children = applyTextStyleToChildren(updated.children || [], resolvedFont, resolvedSize);
  }
  if (calloutType && !blockType && updated.type === 'callout') {
    updated.calloutType = calloutType;
  }
  if (!blockType) return updated;

  const plainText = getElementPlainText(updated);
  if (/^h[1-6]$/.test(blockType)) {
    updated.type = 'heading';
    updated.level = Number(blockType.slice(1));
    delete updated.listType;
    if (updated.children.some((c) => c.type === 'listitem')) {
      updated.children = [{ type: 'text', text: plainText }];
    }
  } else if (blockType === 'paragraph') {
    updated.type = 'paragraph';
    delete updated.level;
    delete updated.listType;
    if (updated.children.some((c) => c.type === 'listitem')) {
      updated.children = [{ type: 'text', text: plainText }];
    }
  } else if (blockType === 'quote') {
    updated.type = 'quote';
    delete updated.level;
    delete updated.listType;
    if (updated.children.some((c) => c.type === 'listitem')) {
      updated.children = [{ type: 'text', text: plainText }];
    }
  } else if (blockType === 'callout') {
    updated.type = 'callout';
    updated.calloutType = calloutType || 'note';
    delete updated.level;
    delete updated.listType;
    updated.children = [{ type: 'paragraph', children: [{ type: 'text', text: plainText }] }];
  } else if (blockType === 'code') {
    updated.type = 'codeblock';
    delete updated.level;
    delete updated.listType;
    updated.children = [{ type: 'text', text: plainText }];
  } else if (blockType === 'bullet' || blockType === 'number' || blockType === 'check') {
    updated.type = 'list';
    updated.listType = blockType;
    delete updated.level;
    if (!updated.children.some((c) => c.type === 'listitem')) {
      const lines = plainText.split(/\n+/).filter(Boolean);
      updated.children = (lines.length ? lines : [plainText]).map((line) => ({
        type: 'listitem',
        ...(blockType === 'check' ? { checked: false } : {}),
        children: [{ type: 'text', text: line }],
      }));
    }
  }
  return updated;
}

function applyInlineMarksToChildren(
  children: CanonicalNode[],
  targetText: string,
  marks: Mark[],
  action: 'add' | 'remove' | 'toggle',
  textColor?: string | null,
  highlightColor?: string | null,
): CanonicalNode[] {
  if (!targetText) return children;
  const out: CanonicalNode[] = [];
  let appliedOnce = false;

  for (const child of children) {
    if (child.type !== 'text') {
      if ('children' in child && Array.isArray(child.children)) {
        out.push({
          ...child,
          children: applyInlineMarksToChildren(
            child.children,
            targetText,
            marks,
            action,
            textColor,
            highlightColor,
          ) as any,
        });
      } else {
        out.push(child);
      }
      continue;
    }

    const idx = !appliedOnce ? child.text.indexOf(targetText) : -1;
    if (idx === -1) {
      out.push(child);
      continue;
    }

    appliedOnce = true;
    const before = child.text.slice(0, idx);
    const match = child.text.slice(idx, idx + targetText.length);
    const after = child.text.slice(idx + targetText.length);

    if (before) out.push({ ...child, text: before });

    const existing = new Set<Mark>(child.marks || []);
    for (const m of marks) {
      if (action === 'add') existing.add(m);
      else if (action === 'remove') existing.delete(m);
      else if (existing.has(m)) existing.delete(m);
      else existing.add(m);
    }
    const nextMarks = Array.from(existing);
    const nextStyle = {
      ...(child.style || {}),
      ...(textColor ? { color: textColor } : {}),
      ...(highlightColor ? { backgroundColor: highlightColor } : {}),
    };
    out.push({
      type: 'text',
      text: match,
      marks: nextMarks.length > 0 ? nextMarks : undefined,
      ...(Object.keys(nextStyle).length > 0 ? { style: nextStyle } : {}),
    });

    if (after) out.push({ ...child, text: after });
  }

  return out;
}

function insertCanonicalAtAnchor(
  children: ElementNode[],
  newNodes: ElementNode[],
  anchorRaw?: string | null,
  position: 'before' | 'after' = 'after',
): void {
  const anchor = (anchorRaw || 'end').trim();
  if (anchor === 'start') {
    children.unshift(...newNodes);
  } else if (anchor === 'end' || anchor === 'cursor') {
    children.push(...newNodes);
  } else {
    const idx = parseBlockIndex(anchor, children.length);
    if (idx === -1) {
      children.push(...newNodes);
    } else {
      const insertIdx = position === 'before' ? idx : idx + 1;
      children.splice(insertIdx, 0, ...newNodes);
    }
  }
}

function replaceTextInChildren(
  children: CanonicalNode[],
  find: string,
  replace: string,
  matchCase: boolean,
  replaceAll: boolean,
): { children: CanonicalNode[]; count: number } {
  let count = 0;
  const flags = `${replaceAll ? 'g' : ''}${matchCase ? '' : 'i'}`;
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, flags);

  const nextChildren = children.map((child) => {
    if (child.type === 'text') {
      if (!replaceAll && count > 0) return child;
      let localHits = 0;
      const newText = child.text.replace(regex, () => {
        localHits += 1;
        return replace;
      });
      count += localHits;
      return localHits > 0 ? { ...child, text: newText } : child;
    }
    if (!('children' in child) || !Array.isArray(child.children)) {
      return child;
    }
    const nested = replaceTextInChildren(
      child.children,
      find,
      replace,
      matchCase,
      replaceAll,
    );
    count += nested.count;
    return nested.count > 0 ? { ...child, children: nested.children as any } : child;
  });

  return { children: nextChildren, count };
}

/**
 * Applies AI editor operations to a CanonicalDocument AST (used for background/closed files
 * across .md, .txt, .docx, .html, and .rtf).
 */
export async function applyOperationsToCanonical(
  sourceDoc: CanonicalDocument,
  operations: AIEditorOperation[],
): Promise<{ document: CanonicalDocument; appliedCount: number }> {
  const doc = cloneDoc(sourceDoc);
  if (!Array.isArray(doc.children)) {
    doc.children = [];
  }

  let appliedCount = 0;

  for (const op of operations) {
    if (op.type === 'clear_document') {
      doc.children = createEmptyDocument().children;
      appliedCount += 1;
      continue;
    }

    if (op.type === 'replace_selection') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx !== -1) {
        const blk = doc.children[idx];
        const res = replaceTextInChildren(
          blk.children,
          op.selected_text,
          op.replacement_text,
          true,
          false,
        );
        if (res.count > 0) {
          doc.children[idx] = { ...blk, children: res.children };
          appliedCount += 1;
        }
      }
      continue;
    }

    if (op.type === 'replace_document') {
      const parsed = await mdAdapter.import(op.content_markdown);
      doc.children = parsed.children.length > 0 ? parsed.children : createEmptyDocument().children;
      appliedCount += 1;
      continue;
    }

    if (op.type === 'replace_block') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx === -1) continue;
      const parsed = await mdAdapter.import(op.content_markdown);
      doc.children.splice(idx, 1, ...parsed.children);
      appliedCount += 1;
      continue;
    }

    if (op.type === 'replace_block_range') {
      const startIdx = parseBlockIndex(op.start_block_id, doc.children.length);
      const endIdx = parseBlockIndex(op.end_block_id, doc.children.length);
      if (startIdx === -1 || endIdx === -1) continue;
      const lo = Math.min(startIdx, endIdx);
      const hi = Math.max(startIdx, endIdx);
      const parsed = await mdAdapter.import(op.content_markdown);
      doc.children.splice(lo, hi - lo + 1, ...parsed.children);
      appliedCount += 1;
      continue;
    }

    if (op.type === 'insert_blocks') {
      const parsed = await mdAdapter.import(op.content_markdown);
      const anchor = (op.anchor_block_id || 'end').trim();
      const pos = op.position || 'after';
      if (anchor === 'start') {
        doc.children.unshift(...parsed.children);
      } else if (anchor === 'end' || anchor === 'cursor') {
        doc.children.push(...parsed.children);
      } else {
        const idx = parseBlockIndex(anchor, doc.children.length);
        if (idx === -1) {
          doc.children.push(...parsed.children);
        } else {
          const insertIdx = pos === 'before' ? idx : idx + 1;
          doc.children.splice(insertIdx, 0, ...parsed.children);
        }
      }
      appliedCount += 1;
      continue;
    }

    if (op.type === 'delete_blocks') {
      const indices = new Set(
        op.block_ids
          .map((id) => parseBlockIndex(id, doc.children.length))
          .filter((i) => i !== -1),
      );
      if (indices.size === 0) continue;
      doc.children = doc.children.filter((_, i) => !indices.has(i));
      if (doc.children.length === 0) {
        doc.children = createEmptyDocument().children;
      }
      appliedCount += 1;
      continue;
    }

    if (op.type === 'find_and_replace') {
      if (!op.find) continue;
      const matchCase = op.match_case ?? false;
      const replaceAll = op.replace_all ?? true;
      const targetIdx = op.block_id
        ? parseBlockIndex(op.block_id, doc.children.length)
        : -1;

      let totalHits = 0;
      doc.children = doc.children.map((block, idx) => {
        if (targetIdx !== -1 && idx !== targetIdx) return block;
        if (!replaceAll && totalHits > 0) return block;
        const res = replaceTextInChildren(
          block.children,
          op.find,
          op.replace,
          matchCase,
          replaceAll,
        );
        totalHits += res.count;
        return res.count > 0 ? { ...block, children: res.children } : block;
      });
      if (totalHits > 0) appliedCount += 1;
      continue;
    }

    if (op.type === 'format_blocks') {
      const indices = new Set(
        op.block_ids
          .map((id) => parseBlockIndex(id, doc.children.length))
          .filter((i) => i !== -1),
      );
      if (indices.size === 0) continue;
      doc.children = doc.children.map((blk, i) =>
        indices.has(i)
          ? applyBlockFormatting(
              blk,
              op.block_type,
              op.alignment,
              op.callout_type,
              op.indent,
              op.line_height,
              op.clear_formatting,
              op.font_family,
              op.font_size,
            )
          : blk,
      );
      appliedCount += 1;
      continue;
    }

    if (op.type === 'format_inline') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx === -1) continue;
      const blk = doc.children[idx];
      doc.children[idx] = {
        ...blk,
        children: applyInlineMarksToChildren(
          blk.children,
          op.target_text,
          op.marks,
          op.action || 'toggle',
          op.text_color,
          op.highlight_color,
        ),
      };
      appliedCount += 1;
      continue;
    }

    if (op.type === 'insert_table') {
      const colAlignments = (op.alignments || []).map((a) =>
        a === 'left' || a === 'center' || a === 'right' ? a : null,
      );
      const tableRows: ElementNode[] = [];
      if (op.headers?.length) {
        tableRows.push({
          type: 'tablerow',
          isHeader: true,
          children: op.headers.map((h, cIdx) => ({
            type: 'tablecell',
            isHeader: true,
            ...(colAlignments[cIdx] ? { align: colAlignments[cIdx]! } : {}),
            children: [{ type: 'text', text: h }],
          })),
        });
      }
      for (const r of op.rows || []) {
        tableRows.push({
          type: 'tablerow',
          children: r.map((val, cIdx) => ({
            type: 'tablecell',
            ...(colAlignments[cIdx] ? { align: colAlignments[cIdx]! } : {}),
            children: [{ type: 'text', text: val }],
          })),
        });
      }
      const tableNode: ElementNode = {
        type: 'table',
        ...(colAlignments.some(Boolean) ? { colAlignments } : {}),
        children: tableRows,
      };
      insertCanonicalAtAnchor(doc.children, [tableNode], op.anchor_block_id, op.position || 'after');
      appliedCount += 1;
      continue;
    }

    if (op.type === 'update_table') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx === -1 || doc.children[idx].type !== 'table') continue;
      const tbl = doc.children[idx];
      const rows = (tbl.children || []).filter((r) => r.type === 'tablerow') as ElementNode[];
      let mod = false;
      if (op.action === 'set_cell' && op.row_index !== undefined && op.col_index !== undefined) {
        const cell = rows[op.row_index]?.children[op.col_index] as ElementNode | undefined;
        if (cell) {
          cell.children = [{ type: 'text', text: op.cell_value || '' }];
          mod = true;
        }
      } else if (op.action === 'add_row') {
        const colCount = rows[0]?.children.length || op.row_values?.length || 1;
        const newRow: ElementNode = {
          type: 'tablerow',
          children: Array.from({ length: colCount }).map((_, c) => ({
            type: 'tablecell',
            children: [{ type: 'text', text: op.row_values?.[c] || '' }],
          })),
        };
        if (typeof op.row_index === 'number' && op.row_index >= 0 && op.row_index < rows.length) {
          rows.splice(op.row_index, 0, newRow);
        } else {
          rows.push(newRow);
        }
        tbl.children = rows;
        mod = true;
      } else if (op.action === 'delete_row' && op.row_index !== undefined && rows.length > 1) {
        if (op.row_index >= 0 && op.row_index < rows.length) {
          rows.splice(op.row_index, 1);
          tbl.children = rows;
          mod = true;
        }
      } else if (op.action === 'add_column') {
        rows.forEach((row, rIdx) => {
          row.children.push({
            type: 'tablecell',
            ...(rIdx === 0 ? { isHeader: true } : {}),
            children: [{ type: 'text', text: rIdx === 0 ? op.col_header || '' : op.col_values?.[rIdx - 1] || '' }],
          });
        });
        mod = true;
      } else if (op.action === 'delete_column' && op.col_index !== undefined) {
        if ((rows[0]?.children.length || 0) > 1) {
          for (const row of rows) {
            if (op.col_index >= 0 && op.col_index < row.children.length) {
              row.children.splice(op.col_index, 1);
            }
          }
          mod = true;
        }
      } else if (op.action === 'set_alignment' && op.col_index !== undefined && op.alignment) {
        for (const row of rows) {
          const cell = row.children[op.col_index] as ElementNode | undefined;
          if (cell) cell.align = op.alignment;
        }
        mod = true;
      }
      if (mod) appliedCount += 1;
      continue;
    }

    if (op.type === 'manage_bookmark') {
      const bmId = op.bookmark_id.trim().toLowerCase().replace(/\s+/g, '-');
      if (op.action === 'add') {
        const idx = op.block_id ? parseBlockIndex(op.block_id, doc.children.length) : 0;
        if (idx >= 0 && idx < doc.children.length) {
          doc.children[idx].children.unshift({
            type: 'bookmark',
            id: bmId,
            label: op.label || op.bookmark_id,
          });
          appliedCount += 1;
        }
      } else if (op.action === 'remove') {
        const stripBm = (nodes: CanonicalNode[]): CanonicalNode[] =>
          nodes.filter((n) => n.type !== 'bookmark' || n.id !== bmId).map((n) =>
            'children' in n && Array.isArray(n.children)
              ? { ...n, children: stripBm(n.children) as any }
              : n,
          );
        doc.children = stripBm(doc.children) as ElementNode[];
        appliedCount += 1;
      } else if (op.action === 'rename') {
        const nextId = (op.new_bookmark_id || op.label || bmId).trim().toLowerCase().replace(/\s+/g, '-');
        const renameBm = (nodes: CanonicalNode[]): CanonicalNode[] =>
          nodes.map((n) => {
            if (n.type === 'bookmark' && n.id === bmId) {
              return { ...n, id: nextId, label: op.label || n.label };
            }
            if ('children' in n && Array.isArray(n.children)) {
              return { ...n, children: renameBm(n.children) as any };
            }
            return n;
          });
        doc.children = renameBm(doc.children) as ElementNode[];
        appliedCount += 1;
      }
      continue;
    }

    if (op.type === 'insert_link') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx === -1) continue;
      const blk = doc.children[idx];
      let linked = false;
      const nextChildren: CanonicalNode[] = [];
      for (const child of blk.children) {
        if (!linked && child.type === 'text') {
          const pos = child.text.indexOf(op.target_text);
          if (pos !== -1) {
            linked = true;
            const before = child.text.slice(0, pos);
            const after = child.text.slice(pos + op.target_text.length);
            if (before) nextChildren.push({ ...child, text: before });
            const linkNode: LinkInlineNode = {
              type: 'link',
              url: op.url,
              ...(op.title ? { title: op.title } : {}),
              children: [{ type: 'text', text: op.target_text }],
            };
            nextChildren.push(linkNode);
            if (after) nextChildren.push({ ...child, text: after });
            continue;
          }
        }
        nextChildren.push(child);
      }
      if (linked) {
        blk.children = nextChildren;
        appliedCount += 1;
      }
      continue;
    }

    if (op.type === 'insert_special_block') {
      if (op.kind === 'footnote') {
        const targetIdx = op.block_id
          ? parseBlockIndex(op.block_id, doc.children.length)
          : doc.children.length - 1;
        if (targetIdx >= 0 && targetIdx < doc.children.length) {
          const fnId = op.footnote_id || '1';
          doc.children[targetIdx].children.push({
            type: 'footnote_ref',
            id: fnId,
            content: op.content_markdown || '',
          });
          doc.meta = {
            ...(doc.meta || {}),
            footnotes: {
              ...(doc.meta?.footnotes || {}),
              [fnId]: [{ type: 'text', text: op.content_markdown || '' }],
            },
          };
          appliedCount += 1;
        }
        continue;
      }
      let special: ElementNode | null = null;
      if (op.kind === 'horizontal_rule') special = { type: 'hr', children: [] };
      else if (op.kind === 'page_break') special = { type: 'pagebreak', children: [] };
      else if (op.kind === 'table_of_contents') special = { type: 'toc', maxDepth: 6, children: [] };
      else if (op.kind === 'callout') {
        const parsed = op.content_markdown ? await mdAdapter.import(op.content_markdown) : null;
        special = {
          type: 'callout',
          calloutType: op.callout_type || 'note',
          children: parsed?.children || [{ type: 'paragraph', children: [] }],
        };
      }
      if (special) {
        insertCanonicalAtAnchor(doc.children, [special], op.anchor_block_id, op.position || 'after');
        appliedCount += 1;
      }
      continue;
    }

    if (op.type === 'toggle_checklist_item') {
      const idx = parseBlockIndex(op.block_id, doc.children.length);
      if (idx !== -1 && doc.children[idx].type === 'list') {
        const item = doc.children[idx].children[op.item_index] as ElementNode | undefined;
        if (item && item.type === 'listitem') {
          item.checked = Boolean(op.checked);
          appliedCount += 1;
        }
      }
      continue;
    }

    if (op.type === 'reorder_blocks') {
      const moveIndices = op.block_ids
        .map((id) => parseBlockIndex(id, doc.children.length))
        .filter((i) => i !== -1);
      const anchorIdx = parseBlockIndex(op.target_anchor_id, doc.children.length);
      if (moveIndices.length === 0 || anchorIdx === -1) continue;
      const moveSet = new Set(moveIndices);
      if (moveSet.has(anchorIdx)) continue;

      const movingBlocks = moveIndices.map((i) => doc.children[i]);
      const anchorBlock = doc.children[anchorIdx];
      const remaining = doc.children.filter((_, i) => !moveSet.has(i));
      const newAnchorPos = remaining.indexOf(anchorBlock);
      if (newAnchorPos === -1) continue;
      const insertAt = op.position === 'before' ? newAnchorPos : newAnchorPos + 1;
      remaining.splice(insertAt, 0, ...movingBlocks);
      doc.children = remaining;
      appliedCount += 1;
    }
  }

  return { document: doc, appliedCount };
}
