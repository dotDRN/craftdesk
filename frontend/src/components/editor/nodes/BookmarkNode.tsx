import React, { useState } from 'react';
import {
  DecoratorNode,
  $applyNodeReplacement,
  $getNodeByKey,
  createCommand,
  type DOMConversionMap,
  type DOMExportOutput,
  type EditorConfig,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread,
} from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Bookmark, Check, Copy, Trash2, X } from 'lucide-react';

export interface BookmarkPayload {
  id: string;
  label?: string;
}

export type SerializedBookmarkNode = Spread<
  {
    bookmarkId: string;
    label: string;
  },
  SerializedLexicalNode
>;

export const INSERT_BOOKMARK_COMMAND: LexicalCommand<BookmarkPayload> =
  createCommand('INSERT_BOOKMARK_COMMAND');

export const REMOVE_BOOKMARK_COMMAND: LexicalCommand<string> =
  createCommand('REMOVE_BOOKMARK_COMMAND');

export function slugifyBookmarkId(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || `bm-${Date.now().toString(36)}`
  );
}

const BookmarkComponent: React.FC<{
  nodeKey: NodeKey;
  bookmarkId: string;
  label: string;
}> = ({ nodeKey, bookmarkId, label }) => {
  const [editor] = useLexicalComposerContext();
  const [isOpen, setIsOpen] = useState(false);
  const [editLabel, setEditLabel] = useState(label);
  const [copied, setCopied] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = editLabel.trim() || bookmarkId;
    const cleanId = slugifyBookmarkId(cleanLabel);
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isBookmarkNode(node)) {
        node.setBookmark(cleanId, cleanLabel);
      }
    });
    setIsOpen(false);
  };

  const handleCopyLink = async () => {
    const hashLink = `#${bookmarkId}`;
    try {
      await navigator.clipboard?.writeText(hashLink);
    } catch {
      // Ignore clipboard permissions in restricted contexts
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const handleDelete = () => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (node) node.remove();
    });
    setIsOpen(false);
  };

  return (
    <span
      id={bookmarkId}
      data-bookmark={label}
      data-testid={`bookmark-node-${bookmarkId}`}
      contentEditable={false}
      className="relative inline-flex items-center align-baseline mx-0.5 select-none"
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setEditLabel(label);
          setIsOpen((p) => !p);
        }}
        title={`Bookmark: ${label} (#${bookmarkId})`}
        className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-primary)]/30 text-[10px] font-medium hover:opacity-90 cursor-pointer no-print"
      >
        <Bookmark size={10} className="fill-current" />
        <span className="max-w-[90px] truncate">{label}</span>
      </button>

      {isOpen && (
        <div
          data-testid="bookmark-popover"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1 w-64 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-2.5 z-50 text-xs text-[var(--text-primary)] no-print"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold text-[11px] text-[var(--text-secondary)]">
              Bookmark Anchor
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
          <form onSubmit={handleSave} className="space-y-2">
            <input
              type="text"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
              placeholder="Bookmark name"
              className="w-full px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            />
            <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
              #{bookmarkId}
            </div>
            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] cursor-pointer"
                  title="Copy #link"
                >
                  <Copy size={11} />
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
                  title="Delete bookmark"
                >
                  <Trash2 size={11} />
                </button>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent-primary)] text-white font-medium cursor-pointer"
              >
                <Check size={11} />
                <span>Save</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </span>
  );
};

export class BookmarkNode extends DecoratorNode<React.JSX.Element> {
  __bookmarkId: string;
  __label: string;

  static getType(): string {
    return 'bookmark';
  }

  static clone(node: BookmarkNode): BookmarkNode {
    return new BookmarkNode(node.__bookmarkId, node.__label, node.__key);
  }

  constructor(bookmarkId: string, label?: string, key?: NodeKey) {
    super(key);
    this.__bookmarkId = slugifyBookmarkId(bookmarkId);
    this.__label = label || bookmarkId;
  }

  getBookmarkId(): string {
    return this.getLatest().__bookmarkId;
  }

  getLabel(): string {
    return this.getLatest().__label;
  }

  setBookmark(id: string, label: string): this {
    const writable = this.getWritable();
    writable.__bookmarkId = slugifyBookmarkId(id);
    writable.__label = label;
    return writable;
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    span.className = 'doc-bookmark-wrapper inline';
    return span;
  }

  updateDOM(): false {
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      a: (domNode: HTMLElement) => {
        const id = domNode.getAttribute('id');
        if (!id || domNode.getAttribute('href')) return null;
        return {
          conversion: () => ({
            node: $createBookmarkNode({
              id,
              label: domNode.getAttribute('data-bookmark') || id,
            }),
          }),
          priority: 1,
        };
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const a = document.createElement('a');
    a.setAttribute('id', this.__bookmarkId);
    a.setAttribute('data-bookmark', this.__label);
    a.className = 'doc-bookmark';
    return { element: a };
  }

  static importJSON(serializedNode: SerializedBookmarkNode): BookmarkNode {
    return $createBookmarkNode({
      id: serializedNode.bookmarkId,
      label: serializedNode.label,
    });
  }

  exportJSON(): SerializedBookmarkNode {
    return {
      type: 'bookmark',
      bookmarkId: this.__bookmarkId,
      label: this.__label,
      version: 1,
    };
  }

  getTextContent(): string {
    return '';
  }

  isInline(): true {
    return true;
  }

  decorate(_editor: LexicalEditor): React.JSX.Element {
    return (
      <BookmarkComponent
        nodeKey={this.__key}
        bookmarkId={this.__bookmarkId}
        label={this.__label}
      />
    );
  }
}

export function $createBookmarkNode(payload: BookmarkPayload): BookmarkNode {
  return $applyNodeReplacement(new BookmarkNode(payload.id, payload.label));
}

export function $isBookmarkNode(
  node: LexicalNode | null | undefined,
): node is BookmarkNode {
  return node instanceof BookmarkNode;
}
