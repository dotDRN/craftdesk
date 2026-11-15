import type { DocumentFormatAdapter } from './FormatAdapter';
import { TextFormatAdapter } from './adapters/TextFormatAdapter';
import { MarkdownFormatAdapter } from './adapters/MarkdownFormatAdapter';
import { HtmlFormatAdapter } from './adapters/HtmlFormatAdapter';
import { DocxFormatAdapter } from './adapters/DocxFormatAdapter';
import { RtfFormatAdapter } from './adapters/RtfFormatAdapter';

class FormatRegistry {
    private adapters: Map<string, DocumentFormatAdapter> = new Map();

    constructor() {
        this.register(new TextFormatAdapter());
        this.register(new MarkdownFormatAdapter());
        this.register(new HtmlFormatAdapter());
        this.register(new DocxFormatAdapter());
        this.register(new RtfFormatAdapter());
    }

    register(adapter: DocumentFormatAdapter) {
        this.adapters.set(adapter.id, adapter);
    }

    getAdapter(id: string): DocumentFormatAdapter | undefined {
        return this.adapters.get(id);
    }

    getAdapterForExtension(filename: string): DocumentFormatAdapter | undefined {
        const parts = filename.split('.');
        if (parts.length < 2) return undefined;
        const ext = parts.pop()?.toLowerCase();
        if (!ext) return undefined;
        const dotted = `.${ext}`;
        
        for (const adapter of this.adapters.values()) {
            if (adapter.extensions.some(e => {
                const lower = e.toLowerCase();
                return lower === dotted || lower === ext;
            })) {
                return adapter;
            }
        }
        return undefined;
    }

    getAllAdapters(): DocumentFormatAdapter[] {
        return Array.from(this.adapters.values());
    }
}

export const formatRegistry = new FormatRegistry();

