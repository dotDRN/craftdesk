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
import { Check, Trash2, X } from 'lucide-react';

export interface FootnotePayload {
  id: string;
  content?: string;
}

export type SerializedFootnoteRefNode = Spread<
  {
    footnoteId: string;
    content: string;
  },
  SerializedLexicalNode
>;

export const INSERT_FOOTNOTE_COMMAND: LexicalCommand<Partial<FootnotePayload>> =
  createCommand('INSERT_FOOTNOTE_COMMAND');

const FootnoteComponent: React.FC<{
  nodeKey: NodeKey;
  footnoteId: string;
  content: string;
}> = ({ nodeKey, footnoteId, content }) => {
  const [editor] = useLexicalComposerContext();
  const [isOpen, setIsOpen] = useState(false);
  const [draftContent, setDraftContent] = useState(content);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isFootnoteRefNode(node)) {
        node.setContent(draftContent.trim());
      }
    });
    setIsOpen(false);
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
      data-footnote-id={footnoteId}
      data-testid={`footnote-ref-${footnoteId}`}
      contentEditable={false}
      className="relative inline-block align-super text-[11px] mx-0.5 select-none"
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDraftContent(content);
          setIsOpen((p) => !p);
        }}
        title={content ? `Footnote [${footnoteId}]: ${content}` : `Edit footnote [${footnoteId}]`}
        className="px-1 py-0.2 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-mono font-semibold hover:opacity-85 cursor-pointer"
      >
        [{footnoteId}]
      </button>

      {isOpen && (
        <div
          data-testid="footnote-popover"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1 w-72 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-2.5 z-50 text-xs text-[var(--text-primary)] no-print"
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="font-semibold text-[11px] text-[var(--text-secondary)]">
              Footnote [{footnoteId}]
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
            <textarea
              rows={2}
              value={draftContent}
              onChange={(e) => setDraftContent(e.target.value)}
              placeholder="Enter footnote citation or note..."
              className="w-full px-2 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs resize-none"
            />
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
              >
                <Trash2 size={11} />
                <span>Remove</span>
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] text-white font-medium cursor-pointer"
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

export class FootnoteRefNode extends DecoratorNode<React.JSX.Element> {
  __footnoteId: string;
  __content: string;

  static getType(): string {
    return 'footnote_ref';
  }

  static clone(node: FootnoteRefNode): FootnoteRefNode {
    return new FootnoteRefNode(node.__footnoteId, node.__content, node.__key);
  }

  constructor(footnoteId: string, content = '', key?: NodeKey) {
    super(key);
    this.__footnoteId = footnoteId;
    this.__content = content;
  }

  getFootnoteId(): string {
    return this.getLatest().__footnoteId;
  }

  getContent(): string {
    return this.getLatest().__content;
  }

  setContent(content: string): this {
    const writable = this.getWritable();
    writable.__content = content;
    return writable;
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    span.className = 'doc-footnote-ref inline';
    return span;
  }

  updateDOM(): false {
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      sup: (domNode: HTMLElement) => {
        if (!domNode.classList.contains('footnote-ref')) return null;
        return {
          conversion: () => {
            const raw = (domNode.textContent || '1').replace(/[\[\]]/g, '').trim() || '1';
            return { node: $createFootnoteRefNode({ id: raw, content: '' }) };
          },
          priority: 1,
        };
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const sup = document.createElement('sup');
    sup.className = 'footnote-ref';
    sup.textContent = `[${this.__footnoteId}]`;
    return { element: sup };
  }

  static importJSON(serializedNode: SerializedFootnoteRefNode): FootnoteRefNode {
    return $createFootnoteRefNode({
      id: serializedNode.footnoteId,
      content: serializedNode.content,
    });
  }

  exportJSON(): SerializedFootnoteRefNode {
    return {
      type: 'footnote_ref',
      footnoteId: this.__footnoteId,
      content: this.__content,
      version: 1,
    };
  }

  getTextContent(): string {
    return `[${this.__footnoteId}]`;
  }

  isInline(): true {
    return true;
  }

  decorate(_editor: LexicalEditor): React.JSX.Element {
    return (
      <FootnoteComponent
        nodeKey={this.__key}
        footnoteId={this.__footnoteId}
        content={this.__content}
      />
    );
  }
}

export function $createFootnoteRefNode(payload: FootnotePayload): FootnoteRefNode {
  return $applyNodeReplacement(new FootnoteRefNode(payload.id, payload.content || ''));
}

export function $isFootnoteRefNode(
  node: LexicalNode | null | undefined,
): node is FootnoteRefNode {
  return node instanceof FootnoteRefNode;
}
