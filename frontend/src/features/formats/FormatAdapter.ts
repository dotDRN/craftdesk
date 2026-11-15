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

export type FormatInputData = File | Blob | ArrayBuffer | Uint8Array | string;
export type FormatExportData = Blob | ArrayBuffer | Uint8Array | string;

/**
 * Normalizes any FormatInputData into a UTF-8 string for text-based format adapters.
 */
export async function inputToText(input: FormatInputData): Promise<string> {
    if (typeof input === 'string') {
        return input;
    }
    if (input instanceof ArrayBuffer || input instanceof Uint8Array) {
        return new TextDecoder('utf-8').decode(input);
    }
    return await input.text();
}

/**
 * Normalizes any FormatInputData into an ArrayBuffer for binary format adapters.
 */
export async function inputToArrayBuffer(input: FormatInputData): Promise<ArrayBuffer> {
    if (input instanceof ArrayBuffer) {
        return input;
    }
    if (input instanceof Uint8Array) {
        const copy = new Uint8Array(input.byteLength);
        copy.set(input);
        return copy.buffer;
    }
    if (typeof input === 'string') {
        const encoded = new TextEncoder().encode(input);
        const copy = new Uint8Array(encoded.byteLength);
        copy.set(encoded);
        return copy.buffer;
    }
    return await input.arrayBuffer();
}

export interface DocumentFormatAdapter {
    id: string;
    name: string;
    extensions: string[];
    mimeType?: string;
    isBinary?: boolean;

    capabilities: FormatCapabilities;
    fidelity: FidelityClassification;

    // Convert an imported file (text or binary buffer) to the Canonical Document
    import(input: FormatInputData): Promise<CanonicalDocument>;

    // Export a Canonical Document back to the target format (text or binary buffer/Blob)
    export(document: CanonicalDocument): Promise<FormatExportData>;
}
