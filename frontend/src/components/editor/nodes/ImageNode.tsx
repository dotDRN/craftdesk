import React, { useEffect, useState } from 'react';
import {
  DecoratorNode,
  $applyNodeReplacement,
  $getNodeByKey,
  createCommand,
  type DOMConversionMap,
  type DOMConversionOutput,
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
import { AlignCenter, AlignLeft, AlignRight, Minus, Plus, Trash2 } from 'lucide-react';
import { resolveWorkspaceImageUrl } from '../../../core/filesystem/WorkspaceAssetManager';
import type { TextAlign } from '../../../features/formats/CanonicalDocument';

export interface ImagePayload {
  src: string;
  alt?: string;
  caption?: string;
  width?: number;
  align?: TextAlign;
}

export type SerializedImageNode = Spread<
  {
    src: string;
    alt: string;
    caption?: string;
    width?: number;
    align?: TextAlign;
  },
  SerializedLexicalNode
>;

export const INSERT_IMAGE_COMMAND: LexicalCommand<ImagePayload> =
  createCommand('INSERT_IMAGE_COMMAND');

const ImageComponent: React.FC<{
  nodeKey: NodeKey;
  src: string;
  alt: string;
  caption?: string;
  width?: number;
  align?: TextAlign;
}> = ({ nodeKey, src, alt, caption, width, align }) => {
  const [editor] = useLexicalComposerContext();
  const [resolvedSrc, setResolvedSrc] = useState(src);

  useEffect(() => {
    let active = true;
    resolveWorkspaceImageUrl(src).then((url) => {
      if (active) setResolvedSrc(url);
    });
    return () => {
      active = false;
    };
  }, [src]);

  const updateImage = (patch: Partial<ImagePayload>) => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if ($isImageNode(node)) {
        if (patch.width !== undefined) node.setWidth(patch.width);
        if (patch.align !== undefined) node.setAlign(patch.align);
        if (patch.caption !== undefined) node.setCaption(patch.caption);
      }
    });
  };

  const removeImage = () => {
    editor.update(() => {
      const node = $getNodeByKey(nodeKey);
      if (node) node.remove();
    });
  };

  const alignClass =
    align === 'center'
      ? 'items-center text-center'
      : align === 'right'
        ? 'items-end text-right'
        : 'items-start text-left';

  return (
    <figure
      data-testid="doc-image-node"
      contentEditable={false}
      className={`group relative my-4 flex flex-col ${alignClass}`}
    >
      <div className="relative inline-block max-w-full rounded border border-transparent group-hover:border-[var(--border-subtle)] transition-colors">
        <img
          src={resolvedSrc}
          alt={alt}
          style={width ? { width: `${width}px`, maxWidth: '100%' } : { maxWidth: '100%' }}
          className="rounded shadow-xs block h-auto"
        />

        {/* Hover toolbar */}
        <div className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 flex items-center gap-0.5 rounded-md bg-[var(--bg-surface)]/95 border border-[var(--border-subtle)] shadow-lg p-1 text-xs transition-opacity no-print">
          <button
            type="button"
            onClick={() => updateImage({ align: 'left' })}
            className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] cursor-pointer"
            title="Align left"
          >
            <AlignLeft size={12} />
          </button>
          <button
            type="button"
            onClick={() => updateImage({ align: 'center' })}
            className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] cursor-pointer"
            title="Align center"
          >
            <AlignCenter size={12} />
          </button>
          <button
            type="button"
            onClick={() => updateImage({ align: 'right' })}
            className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] cursor-pointer"
            title="Align right"
          >
            <AlignRight size={12} />
          </button>
          <div className="w-px h-3 bg-[var(--border-subtle)] mx-0.5" />
          <button
            type="button"
            onClick={() => updateImage({ width: Math.max(120, (width || 480) - 60) })}
            className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] cursor-pointer"
            title="Shrink image"
          >
            <Minus size={12} />
          </button>
          <button
            type="button"
            onClick={() => updateImage({ width: Math.min(720, (width || 480) + 60) })}
            className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] cursor-pointer"
            title="Enlarge image"
          >
            <Plus size={12} />
          </button>
          <div className="w-px h-3 bg-[var(--border-subtle)] mx-0.5" />
          <button
            type="button"
            onClick={removeImage}
            className="p-1 rounded hover:bg-red-500/10 text-[var(--status-error)] cursor-pointer"
            title="Remove image"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {caption && (
        <figcaption className="mt-1.5 text-xs italic text-[var(--text-muted)]">
          {caption}
        </figcaption>
      )}
    </figure>
  );
};

function convertImageElement(domNode: HTMLElement): DOMConversionOutput | null {
  if (domNode instanceof HTMLImageElement) {
    const src = domNode.getAttribute('src') || '';
    const alt = domNode.getAttribute('alt') || '';
    const wAttr = domNode.getAttribute('width');
    const width = wAttr ? parseInt(wAttr, 10) : undefined;
    return {
      node: $createImageNode({
        src,
        alt,
        ...(width && Number.isFinite(width) ? { width } : {}),
      }),
    };
  }
  return null;
}

export class ImageNode extends DecoratorNode<React.JSX.Element> {
  __src: string;
  __alt: string;
  __caption?: string;
  __width?: number;
  __align?: TextAlign;

  static getType(): string {
    return 'image';
  }

  static clone(node: ImageNode): ImageNode {
    return new ImageNode(
      node.__src,
      node.__alt,
      node.__caption,
      node.__width,
      node.__align,
      node.__key,
    );
  }

  constructor(
    src: string,
    alt = '',
    caption?: string,
    width?: number,
    align?: TextAlign,
    key?: NodeKey,
  ) {
    super(key);
    this.__src = src;
    this.__alt = alt;
    this.__caption = caption;
    this.__width = width;
    this.__align = align;
  }

  getSrc(): string {
    return this.getLatest().__src;
  }
  getAlt(): string {
    return this.getLatest().__alt;
  }
  getCaption(): string | undefined {
    return this.getLatest().__caption;
  }
  getWidth(): number | undefined {
    return this.getLatest().__width;
  }
  getAlign(): TextAlign | undefined {
    return this.getLatest().__align;
  }

  setWidth(width: number | undefined): this {
    const writable = this.getWritable();
    writable.__width = width;
    return writable;
  }
  setAlign(align: TextAlign | undefined): this {
    const writable = this.getWritable();
    writable.__align = align;
    return writable;
  }
  setCaption(caption: string | undefined): this {
    const writable = this.getWritable();
    writable.__caption = caption;
    return writable;
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    span.className = 'doc-image-container block';
    return span;
  }

  updateDOM(): false {
    return false;
  }

  static importDOM(): DOMConversionMap | null {
    return {
      img: () => ({
        conversion: convertImageElement,
        priority: 0,
      }),
    };
  }

  exportDOM(): DOMExportOutput {
    const img = document.createElement('img');
    img.setAttribute('src', this.__src);
    img.setAttribute('alt', this.__alt);
    if (this.__width) img.setAttribute('width', String(this.__width));
    return { element: img };
  }

  static importJSON(serializedNode: SerializedImageNode): ImageNode {
    return $createImageNode({
      src: serializedNode.src,
      alt: serializedNode.alt,
      caption: serializedNode.caption,
      width: serializedNode.width,
      align: serializedNode.align,
    });
  }

  exportJSON(): SerializedImageNode {
    return {
      type: 'image',
      src: this.__src,
      alt: this.__alt,
      ...(this.__caption ? { caption: this.__caption } : {}),
      ...(this.__width ? { width: this.__width } : {}),
      ...(this.__align ? { align: this.__align } : {}),
      version: 1,
    };
  }

  getTextContent(): string {
    return this.__alt || this.__caption || '';
  }

  isInline(): false {
    return false;
  }

  decorate(_editor: LexicalEditor): React.JSX.Element {
    return (
      <ImageComponent
        nodeKey={this.__key}
        src={this.__src}
        alt={this.__alt}
        caption={this.__caption}
        width={this.__width}
        align={this.__align}
      />
    );
  }
}

export function $createImageNode(payload: ImagePayload): ImageNode {
  return $applyNodeReplacement(
    new ImageNode(
      payload.src,
      payload.alt || '',
      payload.caption,
      payload.width,
      payload.align,
    ),
  );
}

export function $isImageNode(node: LexicalNode | null | undefined): node is ImageNode {
  return node instanceof ImageNode;
}
