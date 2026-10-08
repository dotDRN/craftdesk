import type { DocumentFormatAdapter } from './FormatAdapter';
import { TextFormatAdapter } from './adapters/TextFormatAdapter';
import { MarkdownFormatAdapter } from './adapters/MarkdownFormatAdapter';
import { HtmlFormatAdapter } from './adapters/HtmlFormatAdapter';

class FormatRegistry {
    private adapters: Map<string, DocumentFormatAdapter> = new Map();

    constructor() {
        this.register(new TextFormatAdapter());
        this.register(new MarkdownFormatAdapter());
        this.register(new HtmlFormatAdapter());
    }

    register(adapter: DocumentFormatAdapter) {
        this.adapters.set(adapter.id, adapter);
    }

    getAdapter(id: string): DocumentFormatAdapter | undefined {
        return this.adapters.get(id);
    }

    getAdapterForExtension(filename: string): DocumentFormatAdapter | undefined {
        const ext = filename.split('.').pop()?.toLowerCase();
        if (!ext) return undefined;
        
        for (const adapter of this.adapters.values()) {
            if (adapter.extensions.includes(`.${ext}`)) {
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

