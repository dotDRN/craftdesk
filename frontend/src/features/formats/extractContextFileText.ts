import mammoth from 'mammoth';
import { apiClient } from '../../api/client';
import {
    extractCanonicalPlainText,
    sanitizeSnapshotToPlainText,
} from './CanonicalDocument';
import { formatRegistry } from './FormatRegistry';
import {
    getFileSystemAdapter,
    hasReadableFileTarget,
    resolveFileTarget,
} from '../../core/filesystem/fileSystemProvider';
import { getBaseName } from '../../core/filesystem/IFileSystemAdapter';
import { nativeFileSystemAdapter } from '../../core/filesystem/NativeFileSystemAdapter';
import type { WorkspaceFile } from '../../stores/useWorkspaceStore';

export const CONTEXT_SUPPORTED_EXTENSIONS = [
    'md',
    'markdown',
    'txt',
    'text',
    'fountain',
    'rtf',
    'docx',
    'html',
    'htm',
] as const;

const MARKUP_TEXT_EXTENSIONS = new Set(['.rtf', '.html', '.htm']);

export function isContextSupportedFile(fileName: string): boolean {
    const ext = fileName.toLowerCase().split('.').pop() || '';
    return (CONTEXT_SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
}

function isMarkupExtension(fileName: string): boolean {
    const lower = fileName.toLowerCase();
    for (const ext of MARKUP_TEXT_EXTENSIONS) {
        if (lower.endsWith(ext)) return true;
    }
    return false;
}

function isDocxExtension(fileName: string): boolean {
    return fileName.toLowerCase().endsWith('.docx');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(''));
}

/**
 * Extracts clean plain text from a .docx binary buffer, preserving paragraphs and tables
 * via mammoth.extractRawText, with fallback to DocxFormatAdapter and backend /api/context/extract.
 */
export async function extractDocxPlainText(
    arrayBuffer: ArrayBuffer,
    fileName = 'document.docx',
): Promise<string> {
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return '';

    // Prefer backend XML extractor outside unit tests because it preserves tables (|),
    // textboxes, headers/footers, footnotes, and tracked insertions (<w:ins>).
    if (import.meta.env.MODE !== 'test') {
        try {
            const res = (await apiClient.post('/context/extract', {
                filename: fileName,
                content_base64: arrayBufferToBase64(arrayBuffer),
            })) as { text?: string };
            const backendText = (res?.text || '').trim();
            if (backendText) {
                return backendText;
            }
        } catch {
            // Fall through to mammoth / DocxFormatAdapter fallback
        }
    }

    const mammothInput =
        typeof Buffer !== 'undefined'
            ? { arrayBuffer, buffer: arrayBuffer as unknown as Buffer }
            : { arrayBuffer };

    try {
        const rawRes = await mammoth.extractRawText(mammothInput);
        const extracted = rawRes?.value?.trim() || '';
        if (extracted) {
            return extracted;
        }
    } catch {
        // Fall through to adapter / backend fallback
    }

    try {
        const adapter = formatRegistry.getAdapterForExtension('.docx');
        if (adapter) {
            const canonical = await adapter.import(arrayBuffer);
            const text = extractCanonicalPlainText(canonical).trim();
            if (text) return text;
        }
    } catch {
        // Return empty string if all extractors fail
    }

    return '';
}

/**
 * Extracts clean plain text from a browser File object (.docx, .rtf, .html, .md, .txt, .fountain).
 */
export async function extractTextFromFileObject(file: File): Promise<string> {
    if (isDocxExtension(file.name)) {
        const buffer =
            typeof file.arrayBuffer === 'function'
                ? await file.arrayBuffer()
                : await new Response(file).arrayBuffer();
        return extractDocxPlainText(buffer, file.name);
    }

    const adapter = formatRegistry.getAdapterForExtension(file.name);
    if (adapter?.isBinary) {
        const buffer =
            typeof file.arrayBuffer === 'function'
                ? await file.arrayBuffer()
                : await new Response(file).arrayBuffer();
        if (!buffer || buffer.byteLength === 0) return '';
        const canonical = await adapter.import(buffer);
        return extractCanonicalPlainText(canonical);
    }

    const rawText = await file.text();
    if (isMarkupExtension(file.name) && adapter) {
        const canonical = await adapter.import(rawText);
        return extractCanonicalPlainText(canonical);
    }
    return sanitizeSnapshotToPlainText(rawText);
}

/**
 * Extracts clean plain text from a WorkspaceFile, preferring live open tab content over disk reads.
 */
export async function extractTextFromWorkspaceFile(
    file: WorkspaceFile,
    openTabs: WorkspaceFile[] = [],
): Promise<string> {
    const adapter = formatRegistry.getAdapterForExtension(file.name);
    const openTab = openTabs.find((t) => t.path === file.path);

    if (openTab) {
        if (openTab.canonicalContent) {
            return extractCanonicalPlainText(openTab.canonicalContent);
        }
        if (openTab.cleanSnapshot) {
            if (isMarkupExtension(file.name) && adapter) {
                const canonical = await adapter.import(openTab.cleanSnapshot);
                return extractCanonicalPlainText(canonical);
            }
            return sanitizeSnapshotToPlainText(openTab.cleanSnapshot);
        }
    }

    if (!hasReadableFileTarget(file)) {
        return '';
    }

    const isBinaryFormat = Boolean(adapter?.isBinary) || isDocxExtension(file.name);
    const fsAdapter = getFileSystemAdapter(file);
    const res = await fsAdapter.readFile(resolveFileTarget(file), {
        binary: isBinaryFormat,
    });

    if (isDocxExtension(file.name)) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            return extractDocxPlainText(res.binaryContent, file.name);
        }
        return '';
    }

    if (isBinaryFormat && adapter) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            const canonical = await adapter.import(res.binaryContent);
            return extractCanonicalPlainText(canonical);
        }
        return '';
    }

    if (isMarkupExtension(file.name) && adapter) {
        const canonical = await adapter.import(res.content);
        return extractCanonicalPlainText(canonical);
    }

    return sanitizeSnapshotToPlainText(res.content);
}

/**
 * Extracts clean plain text from a native OS file path via NativeFileSystemAdapter.
 */
export async function extractTextFromNativePath(
    filePath: string,
): Promise<{ name: string; content: string }> {
    const name = getBaseName(filePath);
    const adapter = formatRegistry.getAdapterForExtension(name);
    const isBinaryFormat = Boolean(adapter?.isBinary) || isDocxExtension(name);
    const res = await nativeFileSystemAdapter.readFile(filePath, {
        binary: isBinaryFormat,
    });

    if (isDocxExtension(name)) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            return { name, content: await extractDocxPlainText(res.binaryContent, name) };
        }
        return { name, content: '' };
    }

    if (isBinaryFormat && adapter) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            const canonical = await adapter.import(res.binaryContent);
            return { name, content: extractCanonicalPlainText(canonical) };
        }
        return { name, content: '' };
    }

    if (isMarkupExtension(name) && adapter) {
        const canonical = await adapter.import(res.content);
        return { name, content: extractCanonicalPlainText(canonical) };
    }

    return { name, content: sanitizeSnapshotToPlainText(res.content) };
}
