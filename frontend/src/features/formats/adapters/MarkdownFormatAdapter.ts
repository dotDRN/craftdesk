import type { CanonicalDocument, ElementNode } from '../CanonicalDocument';
import type { DocumentFormatAdapter } from '../FormatAdapter';
import { lexer } from 'marked';
import type { Token } from 'marked';

export class MarkdownFormatAdapter implements DocumentFormatAdapter {
    id = 'md';
    name = 'Markdown';
    extensions = ['.md', '.markdown'];
    mimeType = 'text/markdown';
    
    capabilities = {
        readable: true,
        writable: true,
        editable: true,
        preservesFormatting: true,
        preservesStructure: true,
        supportsImages: false, // simplified for MVP
        supportsTables: false,
    };
    
    fidelity = 'HIGH' as const;

    async import(input: File | Blob | string): Promise<CanonicalDocument> {
        let text = '';
        if (typeof input === 'string') {
            text = input;
        } else {
            text = await input.text();
        }

        const tokens = lexer(text);
        
        const children = tokens.map(this.parseToken).filter(Boolean) as ElementNode[];
        
        return {
            type: 'document',
            children: children.length ? children : [{ type: 'paragraph', children: [] }]
        };
    }

    private parseToken(token: Token): ElementNode | null {
        if (token.type === 'paragraph') {
            return {
                type: 'paragraph',
                children: [{ type: 'text', text: token.text }] // naive inline parsing for MVP
            };
        }
        if (token.type === 'heading') {
            return {
                type: 'heading',
                level: token.depth,
                children: [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'list') {
            return {
                type: 'list',
                listType: token.ordered ? 'number' : 'bullet',
                children: token.items.map((i: any) => ({
                    type: 'listitem',
                    children: [{ type: 'text', text: i.text }]
                }))
            };
        }
        if (token.type === 'blockquote') {
            return {
                type: 'quote',
                children: [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'code') {
            return {
                type: 'codeblock',
                language: token.lang,
                children: [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'space') return null;
        
        // fallback
        return {
            type: 'paragraph',
            children: [{ type: 'text', text: token.raw }]
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        return document.children.map(this.serializeNode).join('\n\n');
    }

    private serializeNode(node: ElementNode): string {
        const extractInline = (n: any): string => {
            if (n.type === 'text') {
                let txt = n.text;
                if (n.marks?.includes('bold')) txt = `**${txt}**`;
                if (n.marks?.includes('italic')) txt = `_${txt}_`;
                if (n.marks?.includes('code')) txt = `\`${txt}\``;
                return txt;
            }
            if (n.children) return n.children.map(extractInline).join('');
            return '';
        };

        const content = node.children.map(extractInline).join('');

        if (node.type === 'heading') {
            return `${'#'.repeat(node.level || 1)} ${content}`;
        }
        if (node.type === 'quote') {
            return `> ${content}`;
        }
        if (node.type === 'codeblock') {
            return `\`\`\`${node.language || ''}\n${content}\n\`\`\``;
        }
        if (node.type === 'list') {
            const prefix = node.listType === 'number' ? '1.' : '-';
            return node.children.map(li => {
                if (li.type === 'listitem') {
                    return `${prefix} ${(li as any).children.map(extractInline).join('')}`;
                }
                return '';
            }).join('\n');
        }
        
        // paragraph or default
        return content;
    }
}

