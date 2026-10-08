import { createEmptyDocument } from '../CanonicalDocument';
import type { CanonicalDocument } from '../CanonicalDocument';
import type { DocumentFormatAdapter } from '../FormatAdapter';

export class TextFormatAdapter implements DocumentFormatAdapter {
    id = 'txt';
    name = 'Plain Text';
    extensions = ['.txt'];
    mimeType = 'text/plain';
    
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

    async import(input: File | Blob | string): Promise<CanonicalDocument> {
        let text = '';
        if (typeof input === 'string') {
            text = input;
        } else {
            text = await input.text();
        }

        if (!text.trim()) {
            return createEmptyDocument();
        }

        const paragraphs = text.split(/\r?\n\r?\n/);
        return {
            type: 'document',
            children: paragraphs.map(p => ({
                type: 'paragraph',
                children: [{ type: 'text', text: p.replace(/\r?\n/g, ' ') }]
            }))
        };
    }

    async export(document: CanonicalDocument): Promise<string> {
        let text = '';
        for (let i = 0; i < document.children.length; i++) {
            const block = document.children[i];
            
            // Extract all text deeply
            const extractText = (node: any): string => {
                if (node.type === 'text') return node.text;
                if (node.children) return node.children.map(extractText).join('');
                return '';
            };
            
            text += extractText(block);
            if (i < document.children.length - 1) {
                text += '\n\n';
            }
        }
        return text;
    }
}

