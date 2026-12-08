import {
  createCommand,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  $createParagraphNode,
  $createTextNode,
} from 'lexical';
import type {
  ElementNode,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  TextNode,
} from 'lexical';
import {
  $createHeadingNode,
  $createQuoteNode,
} from '@lexical/rich-text';
import type { HeadingTagType } from '@lexical/rich-text';
import {
  $createListNode,
  $createListItemNode,
  $isListNode,
  $isListItemNode,
} from '@lexical/list';
import { $createCodeNode } from '@lexical/code';
import type {
  CanonicalDocument,
  Mark,
  TextAlign,
} from '../../../features/formats/CanonicalDocument';
import {
  canonicalToLexical,
  lexicalToCanonical,
} from '../../../features/editor/CanonicalLexicalConverter';
import {
  editorSupportsRichBlocks,
  markdownToLexicalBlocks,
} from '../../../features/editor/markdownToLexicalBlocks';
import type {
  AIBlockType,
  AIEditorExecutionResult,
  AIEditorOperation,
  IndexedBlock,
} from '../../../core/editor/aiEditorOperationTypes';
import { hashBlockText } from '../../../core/editor/DocumentBlockIndexer';

export interface ExecuteAIEditorCommandsPayload {
  commands: AIEditorOperation[];
  expectedBufferVersion?: number;
  currentBufferVersion?: number;
  blockSnapshot?: IndexedBlock[];
  onResult?: (result: AIEditorExecutionResult) => void;
}

export interface RestoreAISnapshotPayload {
  canonical: CanonicalDocument;
}

export const EXECUTE_AI_EDITOR_COMMANDS: LexicalCommand<ExecuteAIEditorCommandsPayload> =
  createCommand('EXECUTE_AI_EDITOR_COMMANDS');

export const RESTORE_AI_SNAPSHOT_COMMAND: LexicalCommand<RestoreAISnapshotPayload> =
  createCommand('RESTORE_AI_SNAPSHOT_COMMAND');

function getReferencedBlockIds(op: AIEditorOperation): string[] {
  switch (op.type) {
    case 'replace_selection':
    case 'replace_block':
      return [op.block_id];
    case 'replace_block_range':
      return [op.start_block_id, op.end_block_id];
    case 'insert_blocks':
      return op.anchor_block_id &&
        op.anchor_block_id !== 'start' &&
        op.anchor_block_id !== 'end' &&
        op.anchor_block_id !== 'cursor'
        ? [op.anchor_block_id]
        : [];
    case 'delete_blocks':
      return op.block_ids;
    case 'find_and_replace':
      return op.block_id ? [op.block_id] : [];
    case 'format_blocks':
      return op.block_ids;
    case 'format_inline':
      return [op.block_id];
    case 'reorder_blocks':
      return [...op.block_ids, op.target_anchor_id];
    case 'replace_document':
    case 'clear_document':
      return [];
  }
}

function collectTextNodes(node: LexicalNode): TextNode[] {
  if ($isTextNode(node)) return [node];
  if ($isElementNode(node)) {
    const out: TextNode[] = [];
    for (const child of node.getChildren()) {
      out.push(...collectTextNodes(child));
    }
    return out;
  }
  return [];
}

function extractInlineChildren(node: LexicalNode): LexicalNode[] {
  if ($isListNode(node)) {
    const items = node.getChildren();
    const out: LexicalNode[] = [];
    items.forEach((item, idx) => {
      if (idx > 0) out.push($createTextNode('\n'));
      if ($isListItemNode(item)) {
        out.push(...item.getChildren());
      } else {
        out.push($createTextNode(item.getTextContent()));
      }
    });
    return out;
  }
  if ($isElementNode(node)) {
    return node.getChildren();
  }
  return [$createTextNode(node.getTextContent())];
}

function convertNodeBlockType(
  node: LexicalNode,
  targetType: AIBlockType,
  supportsRichBlocks: boolean,
): ElementNode {
  if (!supportsRichBlocks && targetType !== 'paragraph') {
    const p = $createParagraphNode();
    p.append(...extractInlineChildren(node));
    return p;
  }

  if (targetType === 'bullet' || targetType === 'number') {
    const listNode = $createListNode(targetType);
    if ($isListNode(node)) {
      listNode.append(...node.getChildren());
    } else {
      const li = $createListItemNode();
      const children = extractInlineChildren(node);
      if (children.length > 0) {
        li.append(...children);
      } else {
        li.append($createTextNode(node.getTextContent()));
      }
      listNode.append(li);
    }
    return listNode;
  }

  let newBlock: ElementNode;
  if (targetType === 'h1' || targetType === 'h2' || targetType === 'h3') {
    newBlock = $createHeadingNode(targetType as HeadingTagType);
  } else if (targetType === 'quote') {
    newBlock = $createQuoteNode();
  } else if (targetType === 'code') {
    newBlock = $createCodeNode();
  } else {
    newBlock = $createParagraphNode();
  }

  if (targetType === 'code') {
    newBlock.append($createTextNode(node.getTextContent()));
  } else {
    const children = extractInlineChildren(node);
    if (children.length > 0) {
      newBlock.append(...children);
    }
  }
  return newBlock;
}

function applyInlineMarksOnBlock(
  blockNode: LexicalNode,
  targetText: string,
  marks: Mark[],
  action: 'add' | 'remove' | 'toggle',
): boolean {
  if (!targetText) return false;
  const textNodes = collectTextNodes(blockNode);
  if (textNodes.length === 0) return false;

  let cumulative = '';
  const entries: Array<{ node: TextNode; start: number; end: number }> = [];
  for (const tn of textNodes) {
    const start = cumulative.length;
    cumulative += tn.getTextContent();
    entries.push({ node: tn, start, end: cumulative.length });
  }

  const matchStart = cumulative.indexOf(targetText);
  if (matchStart === -1) return false;
  const matchEnd = matchStart + targetText.length;

  const targetSegments: TextNode[] = [];

  for (const entry of entries) {
    if (entry.end <= matchStart || entry.start >= matchEnd) {
      continue;
    }

    const localStart = Math.max(0, matchStart - entry.start);
    const localEnd = Math.min(entry.node.getTextContentSize(), matchEnd - entry.start);

    if (localStart === 0 && localEnd === entry.node.getTextContentSize()) {
      targetSegments.push(entry.node);
      continue;
    }

    const splitPoints: number[] = [];
    if (localStart > 0) splitPoints.push(localStart);
    if (localEnd < entry.node.getTextContentSize()) splitPoints.push(localEnd);

    const parts = entry.node.splitText(...splitPoints);
    if (localStart > 0 && localEnd < entry.node.getTextContentSize()) {
      targetSegments.push(parts[1]);
    } else if (localStart > 0) {
      targetSegments.push(parts[1]);
    } else {
      targetSegments.push(parts[0]);
    }
  }

  for (const seg of targetSegments) {
    for (const mark of marks) {
      const hasMark = seg.hasFormat(mark);
      if (action === 'add' && !hasMark) {
        seg.toggleFormat(mark);
      } else if (action === 'remove' && hasMark) {
        seg.toggleFormat(mark);
      } else if (action === 'toggle') {
        seg.toggleFormat(mark);
      }
    }
  }

  return targetSegments.length > 0;
}

function applyFindAndReplaceOnNodes(
  nodes: LexicalNode[],
  find: string,
  replace: string,
  matchCase: boolean,
  replaceAll: boolean,
): { hitCount: number; affectedKeys: string[] } {
  if (!find) return { hitCount: 0, affectedKeys: [] };
  const flags = `${replaceAll ? 'g' : ''}${matchCase ? '' : 'i'}`;
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, flags);

  let hitCount = 0;
  const affectedKeys: string[] = [];

  for (const topNode of nodes) {
    if (!replaceAll && hitCount > 0) break;
    const textNodes = collectTextNodes(topNode);
    let blockModified = false;

    for (const tn of textNodes) {
      if (!replaceAll && hitCount > 0) break;
      const original = tn.getTextContent();
      let localHits = 0;
      const updated = original.replace(regex, () => {
        localHits += 1;
        return replace;
      });
      if (localHits > 0) {
        tn.setTextContent(updated);
        hitCount += localHits;
        blockModified = true;
      }
    }

    if (blockModified) {
      affectedKeys.push(topNode.getKey());
    }
  }

  return { hitCount, affectedKeys };
}

const FONT_STACK_MAP: Record<string, string> = {
  inter: 'Inter, system-ui, sans-serif',
  georgia: 'Georgia, serif',
  garamond: 'Garamond, serif',
  'jetbrains mono': '"JetBrains Mono", monospace',
};

function resolveFontStack(fontFamily: string): string {
  const clean = fontFamily.trim();
  const mapped = FONT_STACK_MAP[clean.toLowerCase()];
  return mapped || clean;
}

function patchBlockTextStyle(
  blockNode: LexicalNode,
  fontFamily?: string | null,
  fontSize?: string | null,
): void {
  if (!fontFamily && !fontSize) return;
  const textNodes = collectTextNodes(blockNode);
  if (textNodes.length === 0) return;

  for (const tn of textNodes) {
    const styleMap = new Map<string, string>();
    const rawStyle = typeof tn.getStyle === 'function' ? tn.getStyle() : '';
    if (rawStyle) {
      for (const decl of rawStyle.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (prop && val) styleMap.set(prop, val);
      }
    }
    if (fontFamily) {
      styleMap.set('font-family', resolveFontStack(fontFamily));
    }
    if (fontSize) {
      styleMap.set('font-size', fontSize.trim());
    }
    const serialized = Array.from(styleMap.entries())
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    if (typeof tn.setStyle === 'function') {
      tn.setStyle(serialized ? `${serialized};` : '');
    }
  }
}

function replaceSelectionTextInBlock(
  blockNode: LexicalNode,
  selectedText: string,
  replacementText: string,
): boolean {
  if (!selectedText) return false;
  const textNodes = collectTextNodes(blockNode);
  if (textNodes.length === 0) return false;

  let cumulative = '';
  const entries: Array<{ node: TextNode; start: number; end: number }> = [];
  for (const tn of textNodes) {
    const start = cumulative.length;
    cumulative += tn.getTextContent();
    entries.push({ node: tn, start, end: cumulative.length });
  }

  let matchStart = cumulative.indexOf(selectedText);
  if (matchStart === -1) {
    const lowerCum = cumulative.toLowerCase();
    matchStart = lowerCum.indexOf(selectedText.toLowerCase());
  }
  if (matchStart === -1) return false;
  const matchEnd = matchStart + selectedText.length;

  let insertedReplacement = false;
  for (const entry of entries) {
    if (entry.end <= matchStart || entry.start >= matchEnd) {
      continue;
    }
    const text = entry.node.getTextContent();
    const localStart = Math.max(0, matchStart - entry.start);
    const localEnd = Math.min(text.length, matchEnd - entry.start);
    const before = text.slice(0, localStart);
    const after = text.slice(localEnd);

    if (!insertedReplacement) {
      entry.node.setTextContent(`${before}${replacementText}${after}`);
      insertedReplacement = true;
    } else {
      const remaining = `${before}${after}`;
      if (remaining.length > 0) {
        entry.node.setTextContent(remaining);
      } else {
        entry.node.remove();
      }
    }
  }

  return insertedReplacement;
}

function describeOperations(commands: AIEditorOperation[], appliedCount: number): string {
  if (commands.length === 1) {
    const cmd = commands[0];
    switch (cmd.type) {
      case 'replace_selection':
        return `Rewrote selected text in ${cmd.block_id}`;
      case 'replace_block':
      case 'replace_block_range':
        return 'Updated document section';
      case 'insert_blocks':
        return 'Inserted new content';
      case 'delete_blocks':
        return `Removed ${cmd.block_ids.length} block(s)`;
      case 'find_and_replace':
        return `Replaced "${cmd.find}"`;
      case 'format_blocks': {
        const parts = [
          cmd.block_type,
          cmd.font_family,
          cmd.font_size,
          cmd.alignment,
        ].filter(Boolean);
        return parts.length > 0
          ? `Formatted ${cmd.block_ids.length} block(s) (${parts.join(', ')})`
          : `Formatted ${cmd.block_ids.length} block(s)`;
      }
      case 'format_inline':
        return `Styled "${cmd.target_text}"`;
      case 'reorder_blocks':
        return 'Reordered sections';
      case 'replace_document':
        return 'Rewrote document';
      case 'clear_document':
        return 'Cleared document content';
    }
  }
  return `Applied ${appliedCount} AI edits`;
}

/**
 * Executes a batch of AI editor operations inside a single atomic, undoable Lexical update.
 */
export function executeAIEditorCommands(
  editor: LexicalEditor,
  payload: ExecuteAIEditorCommandsPayload,
): AIEditorExecutionResult {
  const beforeCanonical = lexicalToCanonical(editor);
  const supportsRichBlocks = editorSupportsRichBlocks(editor);

  let appliedCount = 0;
  const affectedKeysSet = new Set<string>();
  let failureError: string | undefined;

  // Build snapshot lookup for stale-block detection & stable bN -> lexicalKey mapping
  const snapshotById = new Map<string, IndexedBlock>();
  if (payload.blockSnapshot) {
    for (const blk of payload.blockSnapshot) {
      snapshotById.set(blk.id, blk);
    }
  }

  const bufferChanged =
    payload.expectedBufferVersion !== undefined &&
    payload.currentBufferVersion !== undefined &&
    payload.expectedBufferVersion !== payload.currentBufferVersion;

  // Pre-validate stale targeted blocks before entering mutating update
  if (bufferChanged && payload.blockSnapshot) {
    editor.getEditorState().read(() => {
      for (const op of payload.commands) {
        for (const bid of getReferencedBlockIds(op)) {
          const snap = snapshotById.get(bid);
          if (!snap) continue;
          const node = $getNodeByKey(snap.lexicalKey);
          if (!node || hashBlockText(node.getTextContent()) !== snap.contentHash) {
            failureError = `Block ${bid} changed while AI was generating edits.`;
            return;
          }
        }
      }
    });
  }

  if (failureError) {
    const result: AIEditorExecutionResult = {
      ok: false,
      appliedCount: 0,
      affectedBlockKeys: [],
      beforeCanonical,
      afterCanonical: beforeCanonical,
      summary: failureError,
      error: failureError,
    };
    payload.onResult?.(result);
    return result;
  }

  let result: AIEditorExecutionResult = {
    ok: false,
    appliedCount: 0,
    affectedBlockKeys: [],
    beforeCanonical,
    afterCanonical: beforeCanonical,
    summary: 'Pending',
  };

  const finalizeResult = () => {
    const afterCanonical = lexicalToCanonical(editor);
    result = {
      ok: appliedCount > 0,
      appliedCount,
      affectedBlockKeys: Array.from(affectedKeysSet),
      beforeCanonical,
      afterCanonical,
      summary:
        appliedCount > 0
          ? describeOperations(payload.commands, appliedCount)
          : 'No matching blocks were modified.',
      ...(appliedCount === 0 ? { error: 'No matching blocks found to modify.' } : {}),
    };
    payload.onResult?.(result);
  };

  editor.update(
    () => {
      const root = $getRoot();
      const idToKey = new Map<string, string>();

      if (payload.blockSnapshot && payload.blockSnapshot.length > 0) {
        for (const blk of payload.blockSnapshot) {
          if ($getNodeByKey(blk.lexicalKey)) {
            idToKey.set(blk.id, blk.lexicalKey);
          }
        }
      } else {
        root.getChildren().forEach((child, idx) => {
          idToKey.set(`b${idx}`, child.getKey());
        });
      }

      const resolveNode = (blockId: string): LexicalNode | null => {
        const key = idToKey.get(blockId);
        if (key) {
          const byKey = $getNodeByKey(key);
          if (byKey && byKey.isAttached()) return byKey;
        }
        const m = /^b(\d+)$/i.exec((blockId || '').trim());
        if (m) {
          const idx = parseInt(m[1], 10);
          const children = root.getChildren();
          if (idx >= 0 && idx < children.length) {
            return children[idx];
          }
        }
        return null;
      };

      for (const op of payload.commands) {
        if (op.type === 'clear_document') {
          root.clear();
          const emptyP = $createParagraphNode();
          root.append(emptyP);
          affectedKeysSet.add(emptyP.getKey());
          idToKey.clear();
          idToKey.set('b0', emptyP.getKey());
          appliedCount += 1;
          continue;
        }

        if (op.type === 'replace_document') {
          root.clear();
          const newNodes = markdownToLexicalBlocks(op.content_markdown, supportsRichBlocks);
          for (const n of newNodes) {
            root.append(n);
            affectedKeysSet.add(n.getKey());
          }
          idToKey.clear();
          root.getChildren().forEach((child, idx) => {
            idToKey.set(`b${idx}`, child.getKey());
          });
          appliedCount += 1;
          continue;
        }

        if (op.type === 'replace_selection') {
          let target = resolveNode(op.block_id);
          let ok = target
            ? replaceSelectionTextInBlock(target, op.selected_text, op.replacement_text)
            : false;
          if (!ok) {
            for (const candidate of root.getChildren()) {
              if (replaceSelectionTextInBlock(candidate, op.selected_text, op.replacement_text)) {
                target = candidate;
                ok = true;
                break;
              }
            }
          }
          if (ok && target) {
            affectedKeysSet.add(target.getKey());
            appliedCount += 1;
          }
          continue;
        }

        if (op.type === 'replace_block') {
          const target = resolveNode(op.block_id);
          if (!target) continue;
          const newNodes = markdownToLexicalBlocks(op.content_markdown, supportsRichBlocks);
          const first = newNodes[0];
          target.replace(first);
          affectedKeysSet.add(first.getKey());
          let prev = first;
          for (let i = 1; i < newNodes.length; i++) {
            prev.insertAfter(newNodes[i]);
            prev = newNodes[i];
            affectedKeysSet.add(prev.getKey());
          }
          idToKey.set(op.block_id, first.getKey());
          appliedCount += 1;
          continue;
        }

        if (op.type === 'replace_block_range') {
          const startNode = resolveNode(op.start_block_id);
          const endNode = resolveNode(op.end_block_id);
          if (!startNode || !endNode) continue;

          const children = root.getChildren();
          const startIdx = children.indexOf(startNode);
          const endIdx = children.indexOf(endNode);
          if (startIdx === -1 || endIdx === -1) continue;

          const lo = Math.min(startIdx, endIdx);
          const hi = Math.max(startIdx, endIdx);
          const toRemove = children.slice(lo + 1, hi + 1);
          const newNodes = markdownToLexicalBlocks(op.content_markdown, supportsRichBlocks);

          const anchor = children[lo];
          const first = newNodes[0];
          anchor.replace(first);
          affectedKeysSet.add(first.getKey());
          let prev = first;
          for (let i = 1; i < newNodes.length; i++) {
            prev.insertAfter(newNodes[i]);
            prev = newNodes[i];
            affectedKeysSet.add(prev.getKey());
          }
          for (const rem of toRemove) {
            affectedKeysSet.delete(rem.getKey());
            rem.remove();
          }
          idToKey.set(op.start_block_id, first.getKey());
          appliedCount += 1;
          continue;
        }

        if (op.type === 'insert_blocks') {
          const newNodes = markdownToLexicalBlocks(op.content_markdown, supportsRichBlocks);
          const anchor = (op.anchor_block_id || 'end').trim();
          const pos = op.position || 'after';

          // If the document currently consists of only a single empty paragraph, replace it directly
          const onlyChild = root.getChildrenSize() === 1 ? root.getFirstChild() : null;
          if (
            onlyChild &&
            $isElementNode(onlyChild) &&
            onlyChild.getType() === 'paragraph' &&
            onlyChild.getTextContent().trim().length === 0
          ) {
            const first = newNodes[0];
            onlyChild.replace(first);
            affectedKeysSet.add(first.getKey());
            let prev: LexicalNode = first;
            for (let i = 1; i < newNodes.length; i++) {
              prev.insertAfter(newNodes[i]);
              prev = newNodes[i];
              affectedKeysSet.add(prev.getKey());
            }
            idToKey.set('b0', first.getKey());
            appliedCount += 1;
            continue;
          }

          if (anchor === 'start') {
            const firstChild = root.getFirstChild();
            if (!firstChild) {
              for (const n of newNodes) {
                root.append(n);
                affectedKeysSet.add(n.getKey());
              }
            } else {
              for (const n of newNodes) {
                firstChild.insertBefore(n);
                affectedKeysSet.add(n.getKey());
              }
            }
          } else if (anchor === 'end') {
            for (const n of newNodes) {
              root.append(n);
              affectedKeysSet.add(n.getKey());
            }
          } else if (anchor === 'cursor') {
            const sel = $getSelection();
            const cursorTop = $isRangeSelection(sel)
              ? sel.anchor.getNode().getTopLevelElement()
              : null;
            if (cursorTop && cursorTop.isAttached()) {
              if (pos === 'before') {
                for (const n of newNodes) {
                  cursorTop.insertBefore(n);
                  affectedKeysSet.add(n.getKey());
                }
              } else {
                let prev: LexicalNode = cursorTop;
                for (const n of newNodes) {
                  prev.insertAfter(n);
                  prev = n;
                  affectedKeysSet.add(n.getKey());
                }
              }
            } else {
              for (const n of newNodes) {
                root.append(n);
                affectedKeysSet.add(n.getKey());
              }
            }
          } else {
            const target = resolveNode(anchor);
            if (!target) {
              for (const n of newNodes) {
                root.append(n);
                affectedKeysSet.add(n.getKey());
              }
            } else if (pos === 'before') {
              for (const n of newNodes) {
                target.insertBefore(n);
                affectedKeysSet.add(n.getKey());
              }
            } else {
              let prev: LexicalNode = target;
              for (const n of newNodes) {
                prev.insertAfter(n);
                prev = n;
                affectedKeysSet.add(n.getKey());
              }
            }
          }
          appliedCount += 1;
          continue;
        }

        if (op.type === 'delete_blocks') {
          const targets = op.block_ids
            .map((id) => resolveNode(id))
            .filter((n): n is LexicalNode => Boolean(n && n.isAttached()));
          if (targets.length === 0) continue;
          for (const t of targets) {
            affectedKeysSet.delete(t.getKey());
            t.remove();
          }
          if (root.getChildrenSize() === 0) {
            root.append($createParagraphNode());
          }
          appliedCount += 1;
          continue;
        }

        if (op.type === 'find_and_replace') {
          const targetNodes = op.block_id
            ? (() => {
                const n = resolveNode(op.block_id);
                return n ? [n] : [];
              })()
            : root.getChildren();
          const res = applyFindAndReplaceOnNodes(
            targetNodes,
            op.find,
            op.replace,
            op.match_case ?? false,
            op.replace_all ?? true,
          );
          if (res.hitCount > 0) {
            for (const k of res.affectedKeys) {
              affectedKeysSet.add(k);
            }
            appliedCount += 1;
          }
          continue;
        }

        if (op.type === 'format_blocks') {
          let changedAny = false;
          for (const bid of op.block_ids) {
            const node = resolveNode(bid);
            if (!node || !node.isAttached()) continue;

            let activeNode: LexicalNode = node;
            if (op.block_type) {
              const converted = convertNodeBlockType(
                node,
                op.block_type,
                supportsRichBlocks,
              );
              node.replace(converted);
              activeNode = converted;
              idToKey.set(bid, converted.getKey());
            }

            if (op.alignment && $isElementNode(activeNode)) {
              activeNode.setFormat(op.alignment as TextAlign);
            }

            if (op.font_family || op.font_size) {
              patchBlockTextStyle(activeNode, op.font_family, op.font_size);
            }

            affectedKeysSet.add(activeNode.getKey());
            changedAny = true;
          }
          if (changedAny) appliedCount += 1;
          continue;
        }

        if (op.type === 'format_inline') {
          const node = resolveNode(op.block_id);
          if (!node) continue;
          const ok = applyInlineMarksOnBlock(
            node,
            op.target_text,
            op.marks,
            op.action || 'toggle',
          );
          if (ok) {
            affectedKeysSet.add(node.getKey());
            appliedCount += 1;
          }
          continue;
        }

        if (op.type === 'reorder_blocks') {
          const moving = op.block_ids
            .map((id) => resolveNode(id))
            .filter((n): n is LexicalNode => Boolean(n && n.isAttached()));
          const anchorNode = resolveNode(op.target_anchor_id);
          if (moving.length === 0 || !anchorNode || !anchorNode.isAttached()) continue;
          if (moving.includes(anchorNode)) continue;

          if (op.position === 'before') {
            for (const m of moving) {
              anchorNode.insertBefore(m);
              affectedKeysSet.add(m.getKey());
            }
          } else {
            let prev: LexicalNode = anchorNode;
            for (const m of moving) {
              prev.insertAfter(m);
              prev = m;
              affectedKeysSet.add(m.getKey());
            }
          }
          appliedCount += 1;
        }
      }
    },
    {
      tag: 'ai-agent-edit',
      discrete: true,
      onUpdate: finalizeResult,
    },
  );

  return result;
}

/**
 * Restores a CanonicalDocument snapshot atomically via canonicalToLexical.
 */
export function restoreCanonicalSnapshot(
  editor: LexicalEditor,
  canonical: CanonicalDocument,
): void {
  canonicalToLexical(editor, canonical);
}
