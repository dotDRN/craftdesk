import type { CanonicalDocument, ElementNode, Mark, TextNode } from '../CanonicalDocument';
import type { DocumentFormatAdapter } from '../FormatAdapter';
import { lexer } from 'marked';
import type { Token, Tokens } from 'marked';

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
        
        const children = tokens.map(t => this.parseToken(t)).filter(Boolean) as ElementNode[];
        
        return {
            type: 'document',
            children: children.length ? children : [{ type: 'paragraph', children: [] }]
        };
    }

    private addMark(marks: Mark[], mark: Mark): Mark[] {
        return marks.includes(mark) ? marks : [...marks, mark];
    }

    private parseInlineTokens(tokens?: Token[], inheritedMarks: Mark[] = []): TextNode[] {
        if (!tokens || tokens.length === 0) return [];
        const result: TextNode[] = [];

        for (const token of tokens) {
            if (token.type === 'strong') {
                const strongToken = token as Tokens.Strong;
                result.push(...this.parseInlineTokens(strongToken.tokens, this.addMark(inheritedMarks, 'bold')));
            } else if (token.type === 'em') {
                const emToken = token as Tokens.Em;
                result.push(...this.parseInlineTokens(emToken.tokens, this.addMark(inheritedMarks, 'italic')));
            } else if (token.type === 'codespan') {
                result.push({
                    type: 'text',
                    text: token.text,
                    marks: this.addMark(inheritedMarks, 'code')
                });
            } else if (token.type === 'del') {
                const delToken = token as Tokens.Del;
                result.push(...this.parseInlineTokens(delToken.tokens, this.addMark(inheritedMarks, 'strikethrough')));
            } else if (token.type === 'text') {
                const textToken = token as Tokens.Text;
                if (textToken.tokens && textToken.tokens.length > 0) {
                    result.push(...this.parseInlineTokens(textToken.tokens, inheritedMarks));
                } else {
                    result.push({
                        type: 'text',
                        text: textToken.text,
                        marks: inheritedMarks.length > 0 ? [...inheritedMarks] : undefined
                    });
                }
            } else if (token.type === 'escape') {
                result.push({
                    type: 'text',
                    text: token.text,
                    marks: inheritedMarks.length > 0 ? [...inheritedMarks] : undefined
                });
            } else if (token.type === 'link') {
                const linkToken = token as Tokens.Link;
                if (linkToken.tokens && linkToken.tokens.length > 0) {
                    result.push(...this.parseInlineTokens(linkToken.tokens, inheritedMarks));
                } else {
                    result.push({
                        type: 'text',
                        text: linkToken.text,
                        marks: inheritedMarks.length > 0 ? [...inheritedMarks] : undefined
                    });
                }
            } else if ('text' in token && typeof (token as any).text === 'string') {
                result.push({
                    type: 'text',
                    text: (token as any).text,
                    marks: inheritedMarks.length > 0 ? [...inheritedMarks] : undefined
                });
            }
        }

        return result;
    }

    private parseToken(token: Token): ElementNode | null {
        if (token.type === 'paragraph') {
            const inlineChildren = this.parseInlineTokens(token.tokens);
            return {
                type: 'paragraph',
                children: inlineChildren.length ? inlineChildren : [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'heading') {
            const inlineChildren = this.parseInlineTokens(token.tokens);
            return {
                type: 'heading',
                level: token.depth,
                children: inlineChildren.length ? inlineChildren : [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'list') {
            return {
                type: 'list',
                listType: token.ordered ? 'number' : 'bullet',
                children: token.items.map((i: any) => {
                    const tokens = i.tokens?.flatMap((t: any) => t.tokens || [t]);
                    const inlineChildren = this.parseInlineTokens(tokens);
                    return {
                        type: 'listitem',
                        children: inlineChildren.length ? inlineChildren : [{ type: 'text', text: i.text }]
                    };
                })
            };
        }
        if (token.type === 'blockquote') {
            const tokens = token.tokens?.flatMap((t: any) => t.tokens || [t]);
            const inlineChildren = this.parseInlineTokens(tokens);
            return {
                type: 'quote',
                children: inlineChildren.length ? inlineChildren : [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'code') {
            return {
                type: 'codeblock',
                language: token.lang,
                children: [{ type: 'text', text: token.text }]
            };
        }
        if (token.type === 'hr') {
            return {
                type: 'paragraph',
                children: [{ type: 'text', text: '---' }]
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
        return document.children.map(node => this.serializeNode(node)).join('\n\n');
    }

    private serializeNode(node: ElementNode): string {
        const extractInline = (n: any): string => {
            if (n.type === 'text') {
                const txt = n.text;
                if (!txt) return '';
                if (!n.marks || n.marks.length === 0) return txt;

                const match = txt.match(/^(\s*)(.*?)(\s*)$/s);
                if (!match) return txt;
                const [, leading, core, trailing] = match;
                if (!core) return txt;

                let formatted = core;
                if (n.marks.includes('code')) formatted = `\`${formatted}\``;
                if (n.marks.includes('strikethrough')) formatted = `~~${formatted}~~`;
                if (n.marks.includes('italic')) formatted = `*${formatted}*`;
                if (n.marks.includes('bold')) formatted = `**${formatted}**`;
                return `${leading}${formatted}${trailing}`;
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
            return node.children.map((li, index) => {
                if (li.type === 'listitem') {
                    const prefix = node.listType === 'number' ? `${index + 1}.` : '-';
                    return `${prefix} ${(li as any).children.map(extractInline).join('')}`;
                }
                return '';
            }).join('\n');
        }
        
        // paragraph or default
        return content;
    }
}
