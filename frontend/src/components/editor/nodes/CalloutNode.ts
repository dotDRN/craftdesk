import {
  ElementNode,
  $applyNodeReplacement,
  $createParagraphNode,
  createCommand,
  type DOMConversionMap,
  type DOMConversionOutput,
  type DOMExportOutput,
  type EditorConfig,
  type LexicalCommand,
  type LexicalNode,
  type NodeKey,
  type RangeSelection,
  type SerializedElementNode,
  type Spread,
} from 'lexical';
import type { CalloutType } from '../../../features/formats/CanonicalDocument';

export type SerializedCalloutNode = Spread<
  {
    calloutType: CalloutType;
  },
  SerializedElementNode
>;

export const INSERT_CALLOUT_COMMAND: LexicalCommand<CalloutType> =
  createCommand('INSERT_CALLOUT_COMMAND');

function convertCalloutElement(domNode: HTMLElement): DOMConversionOutput | null {
  const attr = (domNode.getAttribute('data-callout') || 'note').toLowerCase() as CalloutType;
  const valid: CalloutType[] = ['note', 'tip', 'important', 'warning', 'caution'];
  const calloutType = valid.includes(attr) ? attr : 'note';
  return { node: $createCalloutNode(calloutType) };
}

export class CalloutNode extends ElementNode {
  __calloutType: CalloutType;

  static getType(): string {
    return 'callout';
  }

  static clone(node: CalloutNode): CalloutNode {
    return new CalloutNode(node.__calloutType, node.__key);
  }

  constructor(calloutType: CalloutType = 'note', key?: NodeKey) {
    super(key);
    this.__calloutType = calloutType;
  }

  getCalloutType(): CalloutType {
    return this.getLatest().__calloutType;
  }

  setCalloutType(calloutType: CalloutType): this {
    const writable = this.getWritable();
    writable.__calloutType = calloutType;
    return writable;
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const el = document.createElement('aside');
    el.setAttribute('data-callout', this.__calloutType);
    el.className = `doc-callout doc-callout-${this.__calloutType}`;
    return el;
  }

  updateDOM(prevNode: CalloutNode, dom: HTMLElement): boolean {
    if (prevNode.__calloutType !== this.__calloutType) {
      dom.setAttribute('data-callout', this.__calloutType);
      dom.className = `doc-callout doc-callout-${this.__calloutType}`;
    }
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      aside: (node: HTMLElement) => {
        if (!node.hasAttribute('data-callout')) return null;
        return {
          conversion: convertCalloutElement,
          priority: 1,
        };
      },
    };
  }

  exportDOM(): DOMExportOutput {
    const el = document.createElement('aside');
    el.setAttribute('data-callout', this.__calloutType);
    return { element: el };
  }

  static importJSON(serializedNode: SerializedCalloutNode): CalloutNode {
    const node = $createCalloutNode(serializedNode.calloutType);
    node.setFormat(serializedNode.format);
    node.setIndent(serializedNode.indent);
    node.setDirection(serializedNode.direction);
    return node;
  }

  exportJSON(): SerializedCalloutNode {
    return {
      ...super.exportJSON(),
      type: 'callout',
      calloutType: this.__calloutType,
      version: 1,
    };
  }

  insertNewAfter(_selection: RangeSelection, restoreSelection?: boolean): ElementNode {
    const newParagraph = $createParagraphNode();
    this.insertAfter(newParagraph, restoreSelection);
    return newParagraph;
  }

  collapseAtStart(): boolean {
    const paragraph = $createParagraphNode();
    const children = this.getChildren();
    for (const c of children) {
      paragraph.append(c);
    }
    this.replace(paragraph);
    return true;
  }
}

export function $createCalloutNode(calloutType: CalloutType = 'note'): CalloutNode {
  return $applyNodeReplacement(new CalloutNode(calloutType));
}

export function $isCalloutNode(node: LexicalNode | null | undefined): node is CalloutNode {
  return node instanceof CalloutNode;
}
