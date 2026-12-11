import type {
    CalloutType,
    CanonicalDocument,
    CanonicalNode,
    DocumentMeta,
    ElementNode,
    LinkInlineNode,
    Mark,
    TextAlign,
    TextNode,
    TextStyle,
} from '../formats/CanonicalDocument';
import {
    $createParagraphNode,
    $createTextNode,
    $getRoot,
    $isElementNode,
    $isTextNode,
} from 'lexical';
import type { LexicalEditor, LexicalNode, ElementNode as LexicalElementNode } from 'lexical';
import { $createHeadingNode, $isHeadingNode, $createQuoteNode, $isQuoteNode } from '@lexical/rich-text';
import type { HeadingTagType } from '@lexical/rich-text';
import { $createListNode, $createListItemNode, $isListNode, $isListItemNode } from '@lexical/list';
import { $createCodeNode, $isCodeNode } from '@lexical/code';
import { $createLinkNode, $isLinkNode, $isAutoLinkNode, LinkNode } from '@lexical/link';
import {
    $createHorizontalRuleNode,
    $isHorizontalRuleNode,
    HorizontalRuleNode,
} from '@lexical/react/LexicalHorizontalRuleNode';
import {
    $createTableNode,
    $createTableRowNode,
    $createTableCellNode,
    $isTableNode,
    $isTableRowNode,
    $isTableCellNode,
    TableNode,
    TableRowNode,
    TableCellNode,
    TableCellHeaderStates,
} from '@lexical/table';
import { CalloutNode, $createCalloutNode, $isCalloutNode } from '../../components/editor/nodes/CalloutNode';
import { PageBreakNode, $createPageBreakNode, $isPageBreakNode } from '../../components/editor/nodes/PageBreakNode';
import { ImageNode, $createImageNode, $isImageNode } from '../../components/editor/nodes/ImageNode';
import { BookmarkNode, $createBookmarkNode, $isBookmarkNode } from '../../components/editor/nodes/BookmarkNode';
import { FootnoteRefNode, $createFootnoteRefNode, $isFootnoteRefNode } from '../../components/editor/nodes/FootnoteRefNode';
import { TableOfContentsNode, $createTableOfContentsNode, $isTableOfContentsNode } from '../../components/editor/nodes/TableOfContentsNode';

const editorMetaCache = new WeakMap<LexicalEditor, DocumentMeta>();

export function getEditorDocumentMeta(editor: LexicalEditor): DocumentMeta | undefined {
    return editorMetaCache.get(editor);
}

export function setEditorDocumentMeta(editor: LexicalEditor, meta: DocumentMeta | undefined): void {
    if (meta && Object.keys(meta).length > 0) {
        editorMetaCache.set(editor, meta);
    } else {
        editorMetaCache.delete(editor);
    }
}

const ALL_MARKS: Mark[] = [
    'bold',
    'italic',
    'underline',
    'strikethrough',
    'code',
    'subscript',
    'superscript',
    'highlight',
];

function parseStyleString(rawStyle: string): TextStyle | undefined {
    if (!rawStyle || !rawStyle.trim()) return undefined;
    const style: TextStyle = {};
    for (const decl of rawStyle.split(';')) {
        const colonIdx = decl.indexOf(':');
        if (colonIdx <= 0) continue;
        const prop = decl.slice(0, colonIdx).trim().toLowerCase();
        const val = decl.slice(colonIdx + 1).trim();
        if (!val) continue;
        if (prop === 'font-family') style.fontFamily = val;
        else if (prop === 'font-size') style.fontSize = val;
        else if (prop === 'color') style.color = val;
        else if (prop === 'background-color') style.backgroundColor = val;
    }
    return Object.keys(style).length > 0 ? style : undefined;
}

function serializeStyleObject(style?: TextStyle): string {
    if (!style) return '';
    const parts: string[] = [];
    if (style.fontFamily) parts.push(`font-family: ${style.fontFamily}`);
    if (style.fontSize) parts.push(`font-size: ${style.fontSize}`);
    if (style.color) parts.push(`color: ${style.color}`);
    if (style.backgroundColor) parts.push(`background-color: ${style.backgroundColor}`);
    return parts.length > 0 ? `${parts.join('; ')};` : '';
}

function parseLineHeightStyle(rawStyle: string): number | undefined {
    if (!rawStyle) return undefined;
    const m = /(?:^|;)\s*line-height\s*:\s*([0-9.]+)/i.exec(rawStyle);
    if (!m) return undefined;
    const num = parseFloat(m[1]);
    return Number.isFinite(num) && num > 0 ? num : undefined;
}

interface ConverterCapabilities {
    supportsLinks: boolean;
    supportsHr: boolean;
    supportsTables: boolean;
    supportsCallouts: boolean;
    supportsPageBreaks: boolean;
    supportsImages: boolean;
    supportsBookmarks: boolean;
    supportsFootnotes: boolean;
    supportsToc: boolean;
    meta?: DocumentMeta;
}

export const canonicalToLexical = (editor: LexicalEditor, canonical: CanonicalDocument) => {
    setEditorDocumentMeta(editor, canonical.meta);
    const has = typeof editor.hasNodes === 'function';
    const caps: ConverterCapabilities = {
        supportsLinks: has ? editor.hasNodes([LinkNode]) : true,
        supportsHr: has ? editor.hasNodes([HorizontalRuleNode]) : false,
        supportsTables: has ? editor.hasNodes([TableNode, TableRowNode, TableCellNode]) : false,
        supportsCallouts: has ? editor.hasNodes([CalloutNode]) : false,
        supportsPageBreaks: has ? editor.hasNodes([PageBreakNode]) : false,
        supportsImages: has ? editor.hasNodes([ImageNode]) : false,
        supportsBookmarks: has ? editor.hasNodes([BookmarkNode]) : false,
        supportsFootnotes: has ? editor.hasNodes([FootnoteRefNode]) : false,
        supportsToc: has ? editor.hasNodes([TableOfContentsNode]) : false,
        meta: canonical.meta,
    };

    editor.update(
        () => {
            const root = $getRoot();
            root.clear();

            for (const child of canonical.children) {
                const node = buildLexicalNode(child, caps);
                if (node) {
                    root.append(node);
                }
            }
        },
        { discrete: true },
    );
};

const buildLexicalNode = (
    node: CanonicalNode,
    caps: ConverterCapabilities,
): LexicalNode | null => {
    if (node.type === 'text') {
        const textNode = $createTextNode(node.text);
        if (node.marks) {
            for (const mark of node.marks) {
                if (!textNode.hasFormat(mark)) {
                    textNode.toggleFormat(mark);
                }
            }
        }
        const styleStr = serializeStyleObject(node.style);
        if (styleStr) {
            textNode.setStyle(styleStr);
        }
        return textNode;
    }

    if (node.type === 'link') {
        if (caps.supportsLinks) {
            const linkNode = $createLinkNode(node.url, { title: node.title ?? null });
            for (const child of node.children || []) {
                const childLexical = buildLexicalNode(child, caps);
                if (childLexical) {
                    linkNode.append(childLexical);
                }
            }
            return linkNode;
        }
        const spanText = (node.children || [])
            .map((c) => (c.type === 'text' ? c.text : ''))
            .join('');
        return $createTextNode(spanText);
    }

    if (node.type === 'bookmark') {
        if (caps.supportsBookmarks) {
            return $createBookmarkNode({ id: node.id, label: node.label });
        }
        return null;
    }

    if (node.type === 'footnote_ref') {
        let resolvedContent = node.content || '';
        if (!resolvedContent && caps.meta?.footnotes?.[node.id]) {
            resolvedContent = caps.meta.footnotes[node.id]
                .map((n) => (n.type === 'text' ? n.text : ''))
                .join('');
        }
        if (caps.supportsFootnotes) {
            return $createFootnoteRefNode({ id: node.id, content: resolvedContent });
        }
        const tn = $createTextNode(`[${node.id}]`);
        tn.toggleFormat('superscript');
        return tn;
    }

    let elementNode: LexicalElementNode | null = null;

    switch (node.type) {
        case 'paragraph':
            elementNode = $createParagraphNode();
            break;
        case 'heading': {
            const level = Math.min(6, Math.max(1, node.level || 1));
            elementNode = $createHeadingNode(`h${level}` as HeadingTagType);
            break;
        }
        case 'quote':
            elementNode = $createQuoteNode();
            break;
        case 'list':
            elementNode = $createListNode(node.listType || 'bullet');
            break;
        case 'listitem': {
            const li = $createListItemNode(node.checked);
            if (typeof node.checked === 'boolean') {
                li.setChecked(node.checked);
            }
            elementNode = li;
            break;
        }
        case 'codeblock':
            elementNode = $createCodeNode(node.language || undefined);
            break;
        case 'hr': {
            if (caps.supportsHr) {
                return $createHorizontalRuleNode();
            }
            const p = $createParagraphNode();
            p.append($createTextNode('---'));
            return p;
        }
        case 'pagebreak': {
            if (caps.supportsPageBreaks) {
                return $createPageBreakNode();
            }
            const p = $createParagraphNode();
            p.append($createTextNode('---'));
            return p;
        }
        case 'toc': {
            if (caps.supportsToc) {
                return $createTableOfContentsNode(node.maxDepth ?? 6);
            }
            const p = $createParagraphNode();
            p.append($createTextNode('Table of Contents'));
            return p;
        }
        case 'image': {
            if (caps.supportsImages && node.src) {
                return $createImageNode({
                    src: node.src,
                    alt: node.alt || '',
                    caption: node.caption,
                    width: node.width,
                    align: node.align,
                });
            }
            const p = $createParagraphNode();
            p.append($createTextNode(node.alt ? `[Image: ${node.alt}]` : '[Image]'));
            return p;
        }
        case 'callout': {
            if (caps.supportsCallouts) {
                const calloutNode = $createCalloutNode((node.calloutType as CalloutType) || 'note');
                const childNodes = node.children || [];
                if (childNodes.length === 0) {
                    calloutNode.append($createParagraphNode());
                } else if (childNodes.every((c) => c.type === 'text' || c.type === 'link' || c.type === 'bookmark' || c.type === 'footnote_ref')) {
                    const p = $createParagraphNode();
                    for (const c of childNodes) {
                        const built = buildLexicalNode(c, caps);
                        if (built) p.append(built);
                    }
                    calloutNode.append(p);
                } else {
                    for (const c of childNodes) {
                        const built = buildLexicalNode(c, caps);
                        if (built) calloutNode.append(built);
                    }
                }
                return calloutNode;
            }
            elementNode = $createQuoteNode();
            break;
        }
        case 'table': {
            if (caps.supportsTables) {
                const tableNode = $createTableNode();
                const colAligns = node.colAlignments || [];
                for (const rowNodeCanon of node.children || []) {
                    if (rowNodeCanon.type !== 'tablerow') continue;
                    const rowNode = $createTableRowNode();
                    const cells = rowNodeCanon.children || [];
                    cells.forEach((cellCanon, colIdx) => {
                        if (cellCanon.type !== 'tablecell') return;
                        const headerState =
                            cellCanon.isHeader || rowNodeCanon.isHeader
                                ? TableCellHeaderStates.ROW
                                : TableCellHeaderStates.NO_STATUS;
                        const cellNode = $createTableCellNode(headerState);
                        if (cellCanon.backgroundColor) {
                            cellNode.setBackgroundColor(cellCanon.backgroundColor);
                        }
                        const p = $createParagraphNode();
                        const cellAlign = cellCanon.align || colAligns[colIdx];
                        if (cellAlign) p.setFormat(cellAlign);

                        const cellKids = cellCanon.children || [];
                        if (cellKids.length > 0 && cellKids[0].type === 'paragraph') {
                            for (const inner of cellKids) {
                                const built = buildLexicalNode(inner, caps);
                                if (built) cellNode.append(built);
                            }
                        } else {
                            for (const inner of cellKids) {
                                const built = buildLexicalNode(inner, caps);
                                if (built) p.append(built);
                            }
                            cellNode.append(p);
                        }
                        rowNode.append(cellNode);
                    });
                    tableNode.append(rowNode);
                }
                return tableNode;
            }
            elementNode = $createParagraphNode();
            break;
        }
        default:
            elementNode = $createParagraphNode();
            break;
    }

    if (elementNode) {
        if (node.align && typeof elementNode.setFormat === 'function') {
            elementNode.setFormat(node.align);
        }
        if (typeof node.indent === 'number' && node.indent > 0 && typeof elementNode.setIndent === 'function') {
            elementNode.setIndent(node.indent);
        }
        if (typeof node.lineHeight === 'number' && typeof elementNode.setStyle === 'function') {
            elementNode.setStyle(`line-height: ${node.lineHeight};`);
        }
        for (const child of node.children || []) {
            const childLexical = buildLexicalNode(child, caps);
            if (childLexical) {
                elementNode.append(childLexical);
            }
        }
    }

    return elementNode;
};

export const lexicalToCanonical = (editor: LexicalEditor): CanonicalDocument => {
    const cachedMeta = getEditorDocumentMeta(editor);
    const footnotesMap: Record<string, CanonicalNode[]> = {};

    const collectFootnotes = (nodes: CanonicalNode[]) => {
        for (const n of nodes) {
            if (n.type === 'footnote_ref') {
                footnotesMap[n.id] = [{ type: 'text', text: n.content || '' }];
            } else if ('children' in n && Array.isArray(n.children)) {
                collectFootnotes(n.children);
            }
        }
    };

    const children: ElementNode[] = [];
    editor.getEditorState().read(() => {
        const root = $getRoot();
        const built = root
            .getChildren()
            .map(buildCanonicalNode)
            .filter((n): n is ElementNode => Boolean(n && n.type !== 'text' && n.type !== 'link' && n.type !== 'bookmark' && n.type !== 'footnote_ref'));
        children.push(...built);
    });

    collectFootnotes(children);

    const hasFootnotes = Object.keys(footnotesMap).length > 0;
    const mergedMeta: DocumentMeta | undefined =
        cachedMeta || hasFootnotes
            ? {
                  ...(cachedMeta || {}),
                  ...(hasFootnotes
                      ? { footnotes: footnotesMap as DocumentMeta['footnotes'] }
                      : {}),
              }
            : undefined;

    if (mergedMeta && !hasFootnotes && mergedMeta.footnotes) {
        delete mergedMeta.footnotes;
    }

    return {
        type: 'document',
        ...(mergedMeta && Object.keys(mergedMeta).length > 0 ? { meta: mergedMeta } : {}),
        children,
    };
};

const buildCanonicalNode = (node: LexicalNode): CanonicalNode | null => {
    if ($isBookmarkNode(node)) {
        return {
            type: 'bookmark',
            id: node.getBookmarkId(),
            label: node.getLabel(),
        };
    }

    if ($isFootnoteRefNode(node)) {
        return {
            type: 'footnote_ref',
            id: node.getFootnoteId(),
            content: node.getContent(),
        };
    }

    if ($isTableOfContentsNode(node)) {
        return {
            type: 'toc',
            maxDepth: node.getMaxDepth(),
            children: [],
        };
    }
    if ($isHorizontalRuleNode(node)) {
        return {
            type: 'hr',
            children: [],
        };
    }

    if ($isPageBreakNode(node)) {
        return {
            type: 'pagebreak',
            children: [],
        };
    }

    if ($isImageNode(node)) {
        return {
            type: 'image',
            src: node.getSrc(),
            alt: node.getAlt(),
            ...(node.getCaption() ? { caption: node.getCaption() } : {}),
            ...(node.getWidth() ? { width: node.getWidth() } : {}),
            ...(node.getAlign() ? { align: node.getAlign() } : {}),
            children: [],
        };
    }

    if ($isTableNode(node)) {
        const rows: ElementNode[] = [];
        const colAlignments: ('left' | 'center' | 'right' | null)[] = [];
        for (const rowChild of node.getChildren()) {
            if (!$isTableRowNode(rowChild)) continue;
            const cells: ElementNode[] = [];
            let rowHasHeader = false;
            const rowCellNodes = rowChild.getChildren();
            rowCellNodes.forEach((cellChild, colIdx) => {
                if (!$isTableCellNode(cellChild)) return;
                const isHeader = (cellChild.getHeaderStyles() & TableCellHeaderStates.ROW) !== 0;
                if (isHeader) rowHasHeader = true;
                const bg = cellChild.getBackgroundColor() || undefined;
                const cellChildren: CanonicalNode[] = [];
                let cellAlign: TextAlign | undefined;
                for (const inner of cellChild.getChildren()) {
                    const built = buildCanonicalNode(inner);
                    if (built) {
                        if ($isElementNode(inner) && !cellAlign) {
                            const fmt = inner.getFormatType();
                            if (fmt === 'left' || fmt === 'center' || fmt === 'right') {
                                cellAlign = fmt;
                            }
                        }
                        if (built.type === 'paragraph' && built.children) {
                            cellChildren.push(...built.children);
                        } else {
                            cellChildren.push(built);
                        }
                    }
                }
                if (colIdx >= colAlignments.length) {
                    colAlignments.push(cellAlign === 'center' || cellAlign === 'right' || cellAlign === 'left' ? cellAlign : null);
                } else if (!colAlignments[colIdx] && cellAlign && cellAlign !== 'justify') {
                    colAlignments[colIdx] = cellAlign;
                }
                cells.push({
                    type: 'tablecell',
                    ...(isHeader ? { isHeader: true } : {}),
                    ...(bg ? { backgroundColor: bg } : {}),
                    ...(cellAlign ? { align: cellAlign } : {}),
                    children: cellChildren,
                });
            });
            rows.push({
                type: 'tablerow',
                ...(rowHasHeader ? { isHeader: true } : {}),
                children: cells,
            });
        }
        return {
            type: 'table',
            ...(colAlignments.some(Boolean) ? { colAlignments } : {}),
            children: rows,
        };
    }

    if ($isCalloutNode(node)) {
        const children = node.getChildren().map(buildCanonicalNode).filter(Boolean) as CanonicalNode[];
        return {
            type: 'callout',
            calloutType: node.getCalloutType(),
            children,
        };
    }

    if ($isTextNode(node)) {
        const marks: Mark[] = [];
        for (const m of ALL_MARKS) {
            if (node.hasFormat(m)) {
                marks.push(m);
            }
        }
        const style = parseStyleString(typeof node.getStyle === 'function' ? node.getStyle() : '');

        const out: TextNode = {
            type: 'text',
            text: node.getTextContent(),
        };
        if (marks.length > 0) out.marks = marks;
        if (style) out.style = style;
        return out;
    }

    if ($isLinkNode(node) || $isAutoLinkNode(node)) {
        const children = node
            .getChildren()
            .map(buildCanonicalNode)
            .filter(Boolean) as LinkInlineNode['children'];
        const linkOut: LinkInlineNode = {
            type: 'link',
            url: node.getURL(),
            children,
        };
        const title = typeof node.getTitle === 'function' ? node.getTitle() : null;
        if (title) linkOut.title = title;
        return linkOut;
    }

    if ($isElementNode(node)) {
        let type: ElementNode['type'] = 'paragraph';
        const extraProps: Partial<ElementNode> = {};

        if ($isHeadingNode(node)) {
            type = 'heading';
            extraProps.level = parseInt(node.getTag().substring(1), 10) || 1;
        } else if ($isQuoteNode(node)) {
            type = 'quote';
        } else if ($isListNode(node)) {
            type = 'list';
            extraProps.listType = node.getListType();
        } else if ($isListItemNode(node)) {
            type = 'listitem';
            const checked = node.getChecked();
            if (typeof checked === 'boolean') {
                extraProps.checked = checked;
            }
        } else if ($isCodeNode(node)) {
            type = 'codeblock';
            const lang = typeof node.getLanguage === 'function' ? node.getLanguage() : undefined;
            if (lang) {
                extraProps.language = lang;
            }
        }

        const formatType = typeof node.getFormatType === 'function' ? node.getFormatType() : '';
        if (
            formatType === 'center' ||
            formatType === 'right' ||
            formatType === 'justify'
        ) {
            extraProps.align = formatType as TextAlign;
        }

        const indentVal = typeof node.getIndent === 'function' ? node.getIndent() : 0;
        if (indentVal > 0) {
            extraProps.indent = indentVal;
        }

        const lineHeightVal =
            typeof node.getStyle === 'function' ? parseLineHeightStyle(node.getStyle()) : undefined;
        if (lineHeightVal) {
            extraProps.lineHeight = lineHeightVal;
        }

        const children = node.getChildren().map(buildCanonicalNode).filter(Boolean) as CanonicalNode[];

        // Convert plain `---` paragraph back to hr only if explicitly an hr node (or keep paragraph text as-is)
        return {
            type,
            ...extraProps,
            children,
        };
    }

    return null;
};
