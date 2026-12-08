import {
  createEmptyDocument,
  type CanonicalDocument,
  type ElementNode,
  type Mark,
  type TextNode,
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

function getElementPlainText(node: ElementNode | TextNode): string {
  if (node.type === 'text') return node.text;
  return (node.children || []).map(getElementPlainText).join(node.type === 'list' ? '\n' : '');
}

function cloneDoc(doc: CanonicalDocument): CanonicalDocument {
  return JSON.parse(JSON.stringify(doc)) as CanonicalDocument;
}

function applyBlockFormatting(
  el: ElementNode,
  blockType?: AIBlockType | null,
  alignment?: ElementNode['align'] | null,
): ElementNode {
  const updated: ElementNode = cloneDoc({ type: 'document', children: [el] }).children[0];
  if (alignment) {
    updated.align = alignment;
  }
  if (!blockType) return updated;

  const plainText = getElementPlainText(updated);
  if (blockType === 'h1' || blockType === 'h2' || blockType === 'h3') {
    updated.type = 'heading';
    updated.level = Number(blockType.slice(1));
    delete updated.listType;
    if (updated.type === 'heading' && updated.children.some((c) => c.type === 'listitem')) {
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
  } else if (blockType === 'code') {
    updated.type = 'codeblock';
    delete updated.level;
    delete updated.listType;
    updated.children = [{ type: 'text', text: plainText }];
  } else if (blockType === 'bullet' || blockType === 'number') {
    updated.type = 'list';
    updated.listType = blockType;
    delete updated.level;
    if (!updated.children.some((c) => c.type === 'listitem')) {
      const lines = plainText.split(/\n+/).filter(Boolean);
      updated.children = (lines.length ? lines : [plainText]).map((line) => ({
        type: 'listitem',
        children: [{ type: 'text', text: line }],
      }));
    }
  }
  return updated;
}

function applyInlineMarksToChildren(
  children: (TextNode | ElementNode)[],
  targetText: string,
  marks: Mark[],
  action: 'add' | 'remove' | 'toggle',
): (TextNode | ElementNode)[] {
  if (!targetText) return children;
  const out: (TextNode | ElementNode)[] = [];
  let appliedOnce = false;

  for (const child of children) {
    if (child.type !== 'text') {
      out.push({
        ...child,
        children: applyInlineMarksToChildren(child.children, targetText, marks, action),
      });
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
    out.push({
      type: 'text',
      text: match,
      marks: nextMarks.length > 0 ? nextMarks : undefined,
    });

    if (after) out.push({ ...child, text: after });
  }

  return out;
}

function replaceTextInChildren(
  children: (TextNode | ElementNode)[],
  find: string,
  replace: string,
  matchCase: boolean,
  replaceAll: boolean,
): { children: (TextNode | ElementNode)[]; count: number } {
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
    const nested = replaceTextInChildren(
      child.children,
      find,
      replace,
      matchCase,
      replaceAll,
    );
    count += nested.count;
    return nested.count > 0 ? { ...child, children: nested.children } : child;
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
        indices.has(i) ? applyBlockFormatting(blk, op.block_type, op.alignment) : blk,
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
        ),
      };
      appliedCount += 1;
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
