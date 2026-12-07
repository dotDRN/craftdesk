export type Mark = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code';

export interface TextNode {
    type: 'text';
    text: string;
    marks?: Mark[];
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

export interface ElementNode {
    type: 'paragraph' | 'heading' | 'list' | 'listitem' | 'quote' | 'codeblock';
    level?: number; // for headings (1-6)
    listType?: 'bullet' | 'number'; // for lists
    language?: string; // for code blocks
    align?: TextAlign;
    children: (TextNode | ElementNode)[];
}

export interface CanonicalDocument {
    type: 'document';
    children: ElementNode[];
}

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

function extractNodeText(node: TextNode | ElementNode): string {
    if (node.type === 'text') return node.text;
    const childTexts = (node.children || []).map(extractNodeText);
    if (node.type === 'list') return childTexts.join('\n');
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
