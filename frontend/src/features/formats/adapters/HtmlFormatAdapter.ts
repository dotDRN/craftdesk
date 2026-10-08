import type { CanonicalDocument, ElementNode, TextNode } from '../CanonicalDocument';
import type { DocumentFormatAdapter } from '../FormatAdapter';

export class HtmlFormatAdapter implements DocumentFormatAdapter {
    id = 'html';
    name = 'HTML';
    extensions = ['.html', '.htm'];
    mimeType = 'text/html';
    
    capabilities = {
        readable: true,
        writable: true,
        editable: true,
        preservesFormatting: true,
        preservesStructure: true,
        supportsImages: false,
        supportsTables: false,
    };
    
    fidelity = 'MEDIUM' as const; // We only support basic tags

    async import(input: File | Blob | string): Promise<CanonicalDocument> {
        let text = '';
        if (typeof input === 'string') {
            text = input;
        } else {
            text = await input.text();
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');
        
        const children: ElementNode[] = [];
        doc.body.childNodes.forEach(node => {
            const parsed = this.parseNode(node as HTMLElement);
            if (parsed) children.push(parsed as ElementNode);
        });

        return {
            type: 'document',
            children: children.length ? children : [{ type: 'paragraph', children: [] }]
        };
    }

    private parseNode(el: HTMLElement): ElementNode | TextNode | null {
        if (el.nodeType === Node.TEXT_NODE) {
            const txt = el.textContent?.trim();
            if (!txt) return null;
            return { type: 'text', text: txt };
        }

        const tag = el.tagName?.toLowerCase();
        if (!tag) return null;

        let type: ElementNode['type'] = 'paragraph';
        let extraProps: any = {};

        if (tag.match(/^h[1-6]$/)) {
            type = 'heading';
            extraProps.level = parseInt(tag[1]);
        } else if (tag === 'blockquote') {
            type = 'quote';
        } else if (tag === 'ul' || tag === 'ol') {
            type = 'list';
            extraProps.listType = tag === 'ol' ? 'number' : 'bullet';
        } else if (tag === 'li') {
            type = 'listitem';
        } else if (tag === 'pre' || tag === 'code') {
            type = 'codeblock';
        }

        const children: any[] = [];
        el.childNodes.forEach(child => {
            const parsed = this.parseNode(child as HTMLElement);
            if (parsed) children.push(parsed);
        });

        // if there's no children but there is text, wrap it
        if (children.length === 0 && el.textContent) {
            children.push({ type: 'text', text: el.textContent });
        }

        return {
            type,
            ...extraProps,
            children
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        return `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n</head>\n<body>\n${document.children.map(this.serializeNode).join('\n')}\n</body>\n</html>`;
    }

    private serializeNode(node: ElementNode): string {
        const extractInline = (n: any): string => {
            if (n.type === 'text') {
                let txt = n.text;
                if (n.marks?.includes('bold')) txt = `<strong>${txt}</strong>`;
                if (n.marks?.includes('italic')) txt = `<em>${txt}</em>`;
                return txt;
            }
            if (n.children) return n.children.map(extractInline).join('');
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
            return `<pre><code>${content}</code></pre>`;
        }
        if (node.type === 'list') {
            const tag = node.listType === 'number' ? 'ol' : 'ul';
            const items = node.children.map(li => {
                if (li.type === 'listitem') {
                    return `<li>${(li as any).children.map(extractInline).join('')}</li>`;
                }
                return '';
            }).join('\n');
            return `<${tag}>\n${items}\n</${tag}>`;
        }
        
        return `<p>${content}</p>`;
    }
}

