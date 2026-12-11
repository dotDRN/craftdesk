import React from 'react';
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
} from 'lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { Scissors, X } from 'lucide-react';

export type SerializedPageBreakNode = SerializedLexicalNode;

export const INSERT_PAGE_BREAK_COMMAND: LexicalCommand<undefined> = createCommand(
  'INSERT_PAGE_BREAK_COMMAND',
);

const PageBreakComponent: React.FC<{ nodeKey: NodeKey }> = ({ nodeKey }) => {
  const [editor] = useLexicalComposerContext();

  const handleRemove = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (node) node.remove();
    });
  };

  return (
    <div
      data-lexical-page-break="true"
      data-testid="page-break-node"
      contentEditable={false}
      className="doc-page-break group relative my-4 flex items-center justify-center select-none"
    >
      <div className="w-full border-t border-dashed border-[var(--border-subtle)]" />
      <span className="mx-3 inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)] shrink-0">
        <Scissors size={10} />
        Page Break
      </span>
      <div className="w-full border-t border-dashed border-[var(--border-subtle)]" />
      <button
        type="button"
        onClick={handleRemove}
        title="Remove page break"
        aria-label="Remove page break"
        className="opacity-0 group-hover:opacity-100 ml-1 p-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--status-error)] transition-opacity cursor-pointer no-print"
      >
        <X size={11} />
      </button>
    </div>
  );
};

export class PageBreakNode extends DecoratorNode<React.JSX.Element> {
  static getType(): string {
    return 'pagebreak';
  }

  static clone(node: PageBreakNode): PageBreakNode {
    return new PageBreakNode(node.__key);
  }

  constructor(key?: NodeKey) {
    super(key);
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const div = document.createElement('div');
    div.setAttribute('data-lexical-page-break', 'true');
    div.className = 'doc-page-break-wrapper';
    return div;
  }

  updateDOM(): false {
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      div: (node: HTMLElement) => {
        if (
          node.getAttribute('data-page-break') === 'true' ||
          node.classList.contains('page-break')
        ) {
          return {
            conversion: () => ({ node: $createPageBreakNode() }),
            priority: 1,
          };
        }
        return null;
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const div = document.createElement('div');
    div.setAttribute('data-page-break', 'true');
    div.className = 'page-break';
    return { element: div };
  }

  static importJSON(): PageBreakNode {
    return $createPageBreakNode();
  }

  exportJSON(): SerializedPageBreakNode {
    return {
      type: 'pagebreak',
      version: 1,
    };
  }

  getTextContent(): string {
    return '\n';
  }

  isInline(): false {
    return false;
  }

  decorate(_editor: LexicalEditor): React.JSX.Element {
    return <PageBreakComponent nodeKey={this.__key} />;
  }
}

export function $createPageBreakNode(): PageBreakNode {
  return $applyNodeReplacement(new PageBreakNode());
}

export function $isPageBreakNode(
  node: LexicalNode | null | undefined,
): node is PageBreakNode {
  return node instanceof PageBreakNode;
}
