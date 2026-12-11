import React, { useEffect, useState } from 'react';
import {
  DecoratorNode,
  $applyNodeReplacement,
  $getNodeByKey,
  $getRoot,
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
import { $isHeadingNode } from '@lexical/rich-text';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ListTree, Trash2 } from 'lucide-react';
import { slugifyHeading } from '../LinkPopover';

export type SerializedTableOfContentsNode = Spread<
  {
    maxDepth?: number;
  },
  SerializedLexicalNode
>;

export const INSERT_TOC_COMMAND: LexicalCommand<number | undefined> =
  createCommand('INSERT_TOC_COMMAND');

interface TocHeadingItem {
  key: string;
  level: number;
  text: string;
  slug: string;
}

const TableOfContentsComponent: React.FC<{ nodeKey: NodeKey; maxDepth: number }> = ({
  nodeKey,
  maxDepth,
}) => {
  const [editor] = useLexicalComposerContext();
  const [headings, setHeadings] = useState<TocHeadingItem[]>([]);

  useEffect(() => {
    const collectHeadings = () => {
      editor.getEditorState().read(() => {
        const out: TocHeadingItem[] = [];
        for (const child of $getRoot().getChildren()) {
          if ($isHeadingNode(child)) {
            const level = parseInt(child.getTag().slice(1), 10) || 1;
            if (level <= maxDepth) {
              const text = child.getTextContent().trim();
              if (text) {
                out.push({
                  key: child.getKey(),
                  level,
                  text,
                  slug: slugifyHeading(text),
                });
              }
            }
          }
        }
        setHeadings(out);
      });
    };

    collectHeadings();
    return editor.registerUpdateListener(() => {
      collectHeadings();
    });
  }, [editor, maxDepth]);

  const jumpToHeading = (headingKey: string) => {
    const el = editor.getElementByKey(headingKey);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const removeToc = () => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (node) node.remove();
    });
  };

  return (
    <nav
      data-testid="doc-toc-node"
      data-toc="true"
      contentEditable={false}
      className="group relative my-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 select-none"
    >
      <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <ListTree size={14} className="text-[var(--accent-primary)]" />
          <span>Table of Contents</span>
        </div>
        <button
          type="button"
          onClick={removeToc}
          title="Remove Table of Contents"
          aria-label="Remove Table of Contents"
          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/10 text-[var(--status-error)] transition-opacity cursor-pointer no-print"
        >
          <Trash2 size={12} />
        </button>
      </div>

      {headings.length === 0 ? (
        <p className="text-xs italic text-[var(--text-muted)]">
          Add headings (H1–H6) to populate the Table of Contents.
        </p>
      ) : (
        <ul className="space-y-1 text-sm">
          {headings.map((h) => (
            <li
              key={h.key}
              style={{ paddingLeft: `${Math.max(0, h.level - 1) * 14}px` }}
            >
              <a
                href={`#${h.slug}`}
                onClick={(e) => {
                  e.preventDefault();
                  jumpToHeading(h.key);
                }}
                className="text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
};

export class TableOfContentsNode extends DecoratorNode<React.JSX.Element> {
  __maxDepth: number;

  static getType(): string {
    return 'toc';
  }

  static clone(node: TableOfContentsNode): TableOfContentsNode {
    return new TableOfContentsNode(node.__maxDepth, node.__key);
  }

  constructor(maxDepth = 6, key?: NodeKey) {
    super(key);
    this.__maxDepth = maxDepth;
  }

  getMaxDepth(): number {
    return this.getLatest().__maxDepth;
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const div = document.createElement('div');
    div.className = 'doc-toc-wrapper';
    return div;
  }

  updateDOM(): false {
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      nav: (domNode: HTMLElement) => {
        if (domNode.getAttribute('data-toc') !== 'true' && !domNode.classList.contains('table-of-contents')) {
          return null;
        }
        return {
          conversion: () => ({ node: $createTableOfContentsNode() }),
          priority: 1,
        };
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const nav = document.createElement('nav');
    nav.setAttribute('data-toc', 'true');
    nav.className = 'table-of-contents';
    return { element: nav };
  }

  static importJSON(serializedNode: SerializedTableOfContentsNode): TableOfContentsNode {
    return $createTableOfContentsNode(serializedNode.maxDepth);
  }

  exportJSON(): SerializedTableOfContentsNode {
    return {
      type: 'toc',
      maxDepth: this.__maxDepth,
      version: 1,
    };
  }

  getTextContent(): string {
    return '';
  }

  isInline(): false {
    return false;
  }

  decorate(_editor: LexicalEditor): React.JSX.Element {
    return (
      <TableOfContentsComponent
        nodeKey={this.__key}
        maxDepth={this.__maxDepth}
      />
    );
  }
}

export function $createTableOfContentsNode(maxDepth = 6): TableOfContentsNode {
  return $applyNodeReplacement(new TableOfContentsNode(maxDepth));
}

export function $isTableOfContentsNode(
  node: LexicalNode | null | undefined,
): node is TableOfContentsNode {
  return node instanceof TableOfContentsNode;
}
