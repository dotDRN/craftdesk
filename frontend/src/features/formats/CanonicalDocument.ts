export type Mark =
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strikethrough'
    | 'code'
    | 'subscript'
    | 'superscript'
    | 'highlight';

export interface TextStyle {
    fontFamily?: string;
    fontSize?: string;
    color?: string;
    backgroundColor?: string;
}

export interface TextNode {
    type: 'text';
    text: string;
    marks?: Mark[];
    style?: TextStyle;
}

export interface LinkInlineNode {
    type: 'link';
    url: string;
    title?: string;
    children: (TextNode | BookmarkInlineNode | ElementNode)[];
}

export interface BookmarkInlineNode {
    type: 'bookmark';
    id: string;
    label?: string;
}

export interface FootnoteRefNode {
    type: 'footnote_ref';
    id: string;
    content?: string;
}

export type InlineNode = TextNode | LinkInlineNode | BookmarkInlineNode | FootnoteRefNode;

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

export type CalloutType = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export type ElementNodeType =
    | 'paragraph'
    | 'heading'
    | 'list'
    | 'listitem'
    | 'quote'
    | 'codeblock'
    | 'table'
    | 'tablerow'
    | 'tablecell'
    | 'callout'
    | 'hr'
    | 'pagebreak'
    | 'image'
    | 'toc'
    | 'raw';

export interface ElementNode {
    type: ElementNodeType;
    level?: number; // for headings (1-6)
    listType?: 'bullet' | 'number' | 'check'; // for lists
    checked?: boolean; // for checklist listitems
    language?: string; // for code blocks
    align?: TextAlign;
    indent?: number; // indentation level (0..6)
    lineHeight?: number; // e.g. 1.0, 1.15, 1.5, 2.0
    id?: string; // optional heading / element anchor id
    url?: string;
    title?: string;
    calloutType?: CalloutType;
    colAlignments?: ('left' | 'center' | 'right' | null)[];
    isHeader?: boolean;
    colSpan?: number;
    rowSpan?: number;
    backgroundColor?: string;
    src?: string;
    alt?: string;
    caption?: string;
    width?: number;
    maxDepth?: number;
    rawFormat?: 'html' | 'markdown';
    raw?: string;
    children: (InlineNode | ElementNode)[];
}

export interface DocumentMeta {
    frontmatterRaw?: string;
    frontmatter?: Record<string, unknown>;
    pageSize?: 'A4' | 'Letter';
    defaultFontFamily?: string;
    defaultFontSize?: string;
    lineHeight?: number;
    headerText?: string;
    footerText?: string;
    footnotes?: Record<string, InlineNode[]>;
}

export interface CanonicalDocument {
    type: 'document';
    version?: 2;
    meta?: DocumentMeta;
    children: ElementNode[];
}

export type CanonicalNode = InlineNode | ElementNode;

// Helper to create an empty document
export const createEmptyDocument = (): CanonicalDocument => ({
    type: 'document',
    children: [
        {
            type: 'paragraph',
            children: []
        }
    ]
});

export function extractNodeText(node: CanonicalNode): string {
    if (node.type === 'text') return node.text;
    if (node.type === 'bookmark') return '';
    if (node.type === 'footnote_ref') return `[${node.id}]`;
    if (node.type === 'hr') return '---';
    if (node.type === 'pagebreak') return '';
    if (node.type === 'toc') return '';
    if (node.type === 'image') return node.alt || node.caption || '';
    if (node.type === 'raw') return node.raw || '';
    if (node.type === 'link') {
        return (node.children || []).map(extractNodeText).join('');
    }
    const childTexts = (node.children || []).map(extractNodeText);
    if (node.type === 'list') return childTexts.join('\n');
    if (node.type === 'table') return childTexts.join('\n');
    if (node.type === 'tablerow') return childTexts.join(' | ');
    if (node.type === 'listitem') {
        // Handle nested lists cleanly inside list items
        const parts: string[] = [];
        for (const child of node.children || []) {
            if (child.type === 'list') {
                parts.push('\n' + extractNodeText(child));
            } else {
                parts.push(extractNodeText(child));
            }
        }
        return parts.join('');
    }
    return childTexts.join('');
}

/**
 * Extracts clean plain text (preserving headings and paragraph breaks) from a CanonicalDocument.
 */
export function extractCanonicalPlainText(doc?: CanonicalDocument | null): string {
    if (!doc || !Array.isArray(doc.children)) return '';
    return doc.children
        .map((el) => {
            const text = extractNodeText(el);
            if (el.type === 'heading' && el.level) {
                return `${'#'.repeat(Math.min(6, Math.max(1, el.level)))} ${text}`;
            }
            return text;
        })
        .filter((s) => s.trim().length > 0)
        .join('\n\n');
}

/**
 * Extracts clean plain text preserving paragraph text without markdown '#' prefixes
 * (used when callers expect raw prose paragraphs separated by blank lines).
 */
export function extractCanonicalProseText(doc?: CanonicalDocument | null): string {
    if (!doc || !Array.isArray(doc.children)) return '';
    return doc.children
        .map(extractNodeText)
        .filter((s) => s.trim().length > 0)
        .join('\n\n');
}

/**
 * If a string is a serialized CanonicalDocument JSON (`{"type":"document",...}`),
 * extracts its prose text; otherwise returns the string unchanged.
 */
export function sanitizeSnapshotToPlainText(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{"type":"document"')) {
        try {
            const parsed = JSON.parse(trimmed) as CanonicalDocument;
            if (parsed && parsed.type === 'document' && Array.isArray(parsed.children)) {
                return extractCanonicalPlainText(parsed);
            }
        } catch {
            // Fall through and return raw
        }
    }
    return raw;
}
