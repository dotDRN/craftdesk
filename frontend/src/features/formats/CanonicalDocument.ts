export type Mark = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code';

export interface TextNode {
    type: 'text';
    text: string;
    marks?: Mark[];
}

export interface ElementNode {
    type: 'paragraph' | 'heading' | 'list' | 'listitem' | 'quote' | 'codeblock';
    level?: number; // for headings (1-6)
    listType?: 'bullet' | 'number'; // for lists
    language?: string; // for code blocks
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
