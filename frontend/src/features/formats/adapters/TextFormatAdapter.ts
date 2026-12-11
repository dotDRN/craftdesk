import { createEmptyDocument, extractNodeText, type CanonicalDocument, type CanonicalNode } from '../CanonicalDocument';
import { inputToText, type DocumentFormatAdapter, type FormatInputData } from '../FormatAdapter';

export class TextFormatAdapter implements DocumentFormatAdapter {
    id = 'txt';
    name = 'Plain Text';
    extensions = ['.txt'];
    mimeType = 'text/plain';
    isBinary = false;

    capabilities = {
        readable: true,
        writable: true,
        editable: true,
        preservesFormatting: false,
        preservesStructure: false,
        supportsImages: false,
        supportsTables: false,
    };

    fidelity = 'EXACT' as const;

    async import(input: FormatInputData): Promise<CanonicalDocument> {
        const text = await inputToText(input);

        if (!text.trim()) {
            return createEmptyDocument();
        }

        const paragraphs = text.split(/\r?\n\r?\n/);
        return {
            type: 'document',
            children: paragraphs.map((p) => ({
                type: 'paragraph',
                children: [{ type: 'text', text: p }],
            })),
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        const extractNode = (node: CanonicalNode, depth = 0): string => {
            if (node.type === 'text') return node.text;
            if (node.type === 'bookmark' || node.type === 'pagebreak' || node.type === 'toc') return '';
            if (node.type === 'hr') return '---';
            if (node.type === 'footnote_ref') return `[${node.id}]`;
            if (node.type === 'image') return node.alt ? `[Image: ${node.alt}]` : '[Image]';
            if (node.type === 'callout') {
                const tag = (node.calloutType || 'note').toUpperCase();
                const inner = (node.children || []).map((c) => extractNode(c, depth)).filter(Boolean).join('\n');
                return `[${tag}] ${inner}`;
            }
            if (node.type === 'link') {
                const label = (node.children || []).map((c) => extractNode(c, depth)).join('');
                if (!node.url || label === node.url) return label;
                return `${label} (${node.url})`;
            }
            if (node.type === 'list') {
                const indent = '  '.repeat(depth);
                let num = 1;
                return (node.children || [])
                    .map((li) => {
                        if (li.type !== 'listitem') return extractNode(li, depth);
                        const prefix =
                            node.listType === 'number'
                                ? `${num++}. `
                                : node.listType === 'check'
                                  ? li.checked
                                      ? '[x] '
                                      : '[ ] '
                                  : '- ';
                        const textParts: string[] = [];
                        const nestedParts: string[] = [];
                        for (const c of li.children || []) {
                            if (c.type === 'list') {
                                nestedParts.push(extractNode(c, depth + 1));
                            } else {
                                textParts.push(extractNode(c, depth));
                            }
                        }
                        const line = `${indent}${prefix}${textParts.join('')}`;
                        return nestedParts.length > 0 ? `${line}\n${nestedParts.join('\n')}` : line;
                    })
                    .join('\n');
            }
            if (node.type === 'table') {
                return (node.children || [])
                    .map((row) => extractNode(row, depth))
                    .filter(Boolean)
                    .join('\n');
            }
            if (node.type === 'tablerow') {
                return (node.children || [])
                    .map((cell) => extractNode(cell, depth))
                    .join(' | ');
            }
            if ('children' in node && Array.isArray(node.children)) {
                return node.children.map((c) => extractNode(c, depth)).join('');
            }
            return '';
        };

        const parts: string[] = [];
        for (const block of document.children) {
            if (block.type === 'toc') {
                const maxDepth = block.maxDepth ?? 6;
                const tocLines = document.children
                    .filter((c) => c.type === 'heading' && (c.level || 1) <= maxDepth)
                    .map((c) => `${'  '.repeat(Math.max(0, (c.level || 1) - 1))}- ${extractNodeText(c).trim()}`);
                if (tocLines.length > 0) parts.push(tocLines.join('\n'));
                continue;
            }
            parts.push(extractNode(block));
        }

        const fnEntries = new Map<string, string>();
        if (document.meta?.footnotes) {
            for (const [id, nodes] of Object.entries(document.meta.footnotes)) {
                fnEntries.set(id, nodes.map(extractNodeText).join(''));
            }
        }
        const scanFn = (nodes: CanonicalNode[]) => {
            for (const n of nodes) {
                if (n.type === 'footnote_ref' && !fnEntries.has(n.id)) {
                    fnEntries.set(n.id, n.content || '');
                } else if ('children' in n && Array.isArray(n.children)) {
                    scanFn(n.children);
                }
            }
        };
        scanFn(document.children);
        if (fnEntries.size > 0) {
            parts.push(
                Array.from(fnEntries.entries())
                    .map(([id, text]) => `[${id}]: ${text}`)
                    .join('\n'),
            );
        }
        return parts.join('\n\n');
    }
}
