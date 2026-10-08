import type { CanonicalDocument } from './CanonicalDocument';

export interface FormatCapabilities {
    readable: boolean;
    writable: boolean;
    editable: boolean;
    preservesFormatting: boolean;
    preservesStructure: boolean;
    supportsImages: boolean;
    supportsTables: boolean;
}

export type FidelityClassification = 'EXACT' | 'HIGH' | 'MEDIUM' | 'LOW' | 'LOSSY' | 'LAYOUT_DEPENDENT';

export interface DocumentFormatAdapter {
    id: string;
    name: string;
    extensions: string[];
    mimeType?: string;
    
    capabilities: FormatCapabilities;
    fidelity: FidelityClassification;

    // Convert an imported file to the Canonical Document
    import(input: File | Blob | string): Promise<CanonicalDocument>;

    // Export a Canonical Document back to the target format
    export(document: CanonicalDocument): Promise<Blob | string>;
}

