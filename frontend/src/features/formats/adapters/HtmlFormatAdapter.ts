import { createEmptyDocument, type CanonicalDocument, type ElementNode, type Mark, type TextNode } from '../CanonicalDocument';
import { inputToText, type DocumentFormatAdapter, type FormatInputData } from '../FormatAdapter';

const INLINE_TAG_MARKS: Record<string, Mark> = {
    strong: 'bold',
    b: 'bold',
    em: 'italic',
    i: 'italic',
    u: 'underline',
    s: 'strikethrough',
    strike: 'strikethrough',
    del: 'strikethrough',
    code: 'code',
};

export class HtmlFormatAdapter implements DocumentFormatAdapter {
    id = 'html';
    name = 'HTML';
    extensions = ['.html', '.htm'];
    mimeType = 'text/html';
    isBinary = false;
    
    capabilities = {
        readable: true,
        writable: true,
        editable: true,
        preservesFormatting: true,
        preservesStructure: true,
        supportsImages: false,
        supportsTables: false,
    };
    
    fidelity = 'HIGH' as const;

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const text = await inputToText(input);
        if (!text.trim()) {
            return createEmptyDocument();
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');
        
        const children: ElementNode[] = [];
        doc.body.childNodes.forEach(node => {
            const parsed = this.parseBlockNode(node);
            if (parsed) {
                if (Array.isArray(parsed)) {
                    children.push(...parsed);
                } else {
                    children.push(parsed);
                }
            }
        });

        return {
            type: 'document',
            children: children.length ? children : [{ type: 'paragraph', children: [] }]
        };
    }

    private parseInlineNodes(node: Node, activeMarks: Mark[] = []): TextNode[] {
        if (node.nodeType === Node.TEXT_NODE) {
            const raw = node.textContent ?? '';
            if (!raw) return [];
            const textNode: TextNode = { type: 'text', text: raw };
            if (activeMarks.length > 0) {
                textNode.marks = Array.from(new Set(activeMarks));
            }
            return [textNode];
        }

        if (node.nodeType !== Node.ELEMENT_NODE) {
            return [];
        }

        const el = node as HTMLElement;
        const tag = el.tagName?.toLowerCase();
        if (!tag) return [];

        if (tag === 'br') {
            return [{ type: 'text', text: '\n', ...(activeMarks.length ? { marks: Array.from(new Set(activeMarks)) } : {}) }];
        }

        const nextMarks = INLINE_TAG_MARKS[tag]
            ? [...activeMarks, INLINE_TAG_MARKS[tag]]
            : activeMarks;

        const results: TextNode[] = [];
        el.childNodes.forEach(child => {
            results.push(...this.parseInlineNodes(child, nextMarks));
        });
        return results;
    }

    private parseBlockNode(node: Node): ElementNode | ElementNode[] | null {
        if (node.nodeType === Node.TEXT_NODE) {
            const txt = node.textContent?.trim();
            if (!txt) return null;
            return {
                type: 'paragraph',
                children: [{ type: 'text', text: txt }]
            };
        }

        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }

        const el = node as HTMLElement;
        const tag = el.tagName?.toLowerCase();
        if (!tag) return null;

        if (/^h[1-6]$/.test(tag)) {
            const level = parseInt(tag[1], 10);
            return {
                type: 'heading',
                level,
                children: this.parseInlineNodes(el),
            };
        }

        if (tag === 'blockquote') {
            // A blockquote may contain nested <p> elements or direct inline nodes
            const inlineChildren: TextNode[] = [];
            el.childNodes.forEach(child => {
                inlineChildren.push(...this.parseInlineNodes(child));
            });
            return {
                type: 'quote',
                children: inlineChildren,
            };
        }

        if (tag === 'pre') {
            const codeText = el.textContent ?? '';
            return {
                type: 'codeblock',
                children: codeText ? [{ type: 'text', text: codeText }] : [],
            };
        }

        if (tag === 'ul' || tag === 'ol') {
            const listType = tag === 'ol' ? 'number' : 'bullet';
            const items: ElementNode[] = [];
            el.childNodes.forEach(child => {
                if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName.toLowerCase() === 'li') {
                    items.push({
                        type: 'listitem',
                        children: this.parseInlineNodes(child),
                    });
                }
            });
            return {
                type: 'list',
                listType,
                children: items,
            };
        }

        if (tag === 'div' || tag === 'section' || tag === 'article') {
            const nested: ElementNode[] = [];
            el.childNodes.forEach(child => {
                const parsed = this.parseBlockNode(child);
                if (parsed) {
                    if (Array.isArray(parsed)) nested.push(...nested, ...parsed);
                    else nested.push(parsed);
                }
            });
            if (nested.length > 0) return nested;
        }

        const inlineChildren = this.parseInlineNodes(el);
        return {
            type: 'paragraph',
            children: inlineChildren,
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        return `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n</head>\n<body>\n${document.children.map(n => this.serializeNode(n)).join('\n')}\n</body>\n</html>`;
    }

    private serializeNode(node: ElementNode): string {
        const extractInline = (n: TextNode | ElementNode): string => {
            if (n.type === 'text') {
                let txt = n.text;
                if (n.marks?.includes('code')) txt = `<code>${txt}</code>`;
                if (n.marks?.includes('strikethrough')) txt = `<s>${txt}</s>`;
                if (n.marks?.includes('underline')) txt = `<u>${txt}</u>`;
                if (n.marks?.includes('italic')) txt = `<em>${txt}</em>`;
                if (n.marks?.includes('bold')) txt = `<strong>${txt}</strong>`;
                return txt;
            }
            if ('children' in n && Array.isArray(n.children)) {
                return n.children.map(extractInline).join('');
            }
            return '';
        };

        const content = node.children.map(extractInline).join('');

        if (node.type === 'heading') {
            const lvl = node.level || 1;
            return `<h${lvl}>${content}</h${lvl}>`;
        }
        if (node.type === 'quote') {
            return `<blockquote>${content}</blockquote>`;
        }
        if (node.type === 'codeblock') {
            const rawCode = node.children.map(c => (c.type === 'text' ? c.text : '')).join('');
            return `<pre><code>${rawCode}</code></pre>`;
        }
        if (node.type === 'list') {
            const tag = node.listType === 'number' ? 'ol' : 'ul';
            const items = node.children.map(li => {
                if (li.type === 'listitem') {
                    return `<li>${li.children.map(extractInline).join('')}</li>`;
                }
                return '';
            }).filter(Boolean).join('\n');
            return `<${tag}>\n${items}\n</${tag}>`;
        }
        
        return `<p>${content}</p>`;
    }
}
