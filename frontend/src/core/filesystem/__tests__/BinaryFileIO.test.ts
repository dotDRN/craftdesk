import { describe, it, expect, beforeEach } from 'vitest';
import { BrowserFileSystemAdapter, isBinaryFileName } from '../BrowserFileSystemAdapter';
import { FileConflictError } from '../FileConflictError';
import { inputToText, inputToArrayBuffer, type DocumentFormatAdapter, type FormatInputData } from '../../../features/formats/FormatAdapter';
import { formatRegistry } from '../../../features/formats/FormatRegistry';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { draftManager } from '../../recovery/DraftManager';
import type { CanonicalDocument, TextNode } from '../../../features/formats/CanonicalDocument';

const createMockBinaryFileHandle = (name: string, initialBytes: Uint8Array, initialTimestamp: number) => {
    let currentBytes = new Uint8Array(initialBytes);
    let currentTimestamp = initialTimestamp;

    return {
        name,
        kind: 'file' as const,
        getFile: async () => ({
            name,
            arrayBuffer: async () => currentBytes.buffer.slice(
                currentBytes.byteOffset,
                currentBytes.byteOffset + currentBytes.byteLength
            ),
            text: async () => new TextDecoder().decode(currentBytes),
            lastModified: currentTimestamp,
        }),
        createWritable: async () => {
            let pendingBytes: Uint8Array<ArrayBuffer> | null = null;
            return {
                write: async (chunk: string | ArrayBuffer | Uint8Array | Blob) => {
                    if (typeof chunk === 'string') {
                        pendingBytes = new Uint8Array(new TextEncoder().encode(chunk));
                    } else if (chunk instanceof ArrayBuffer) {
                        pendingBytes = new Uint8Array(chunk);
                    } else if (chunk instanceof Uint8Array) {
                        pendingBytes = new Uint8Array(chunk);
                    } else if (chunk instanceof Blob) {
                        const ab = await chunk.arrayBuffer();
                        pendingBytes = new Uint8Array(ab);
                    }
                },
                close: async () => {
                    if (pendingBytes) {
                        currentBytes = pendingBytes;
                    }
                    currentTimestamp = Date.now();
                },
            };
        },
        _simulateExternalEdit: (newBytes: Uint8Array, newTimestamp: number) => {
            currentBytes = new Uint8Array(newBytes);
            currentTimestamp = newTimestamp;
        },
        _getBytes: () => currentBytes,
        _getLastModified: () => currentTimestamp,
    };
};

describe('Phase 1: Binary-Safe File I/O & FormatAdapter Normalization', () => {
    let adapter: BrowserFileSystemAdapter;

    beforeEach(async () => {
        adapter = new BrowserFileSystemAdapter();
        useWorkspaceStore.setState({
            openTabs: [],
            activeTabPath: null,
            pendingConflict: null,
            pendingDraftRecovery: null,
        });
        const drafts = await draftManager.getAllDrafts();
        for (const d of drafts) {
            await draftManager.clearDraft(d.filePath);
        }
    });

    it('isBinaryFileName accurately distinguishes binary vs text extensions', () => {
        expect(isBinaryFileName('manuscript.docx')).toBe(true);
        expect(isBinaryFileName('CH01.DOCX')).toBe(true);
        expect(isBinaryFileName('export.pdf')).toBe(true);
        expect(isBinaryFileName('chapter.md')).toBe(false);
        expect(isBinaryFileName('notes.txt')).toBe(false);
        expect(isBinaryFileName('index.html')).toBe(false);
        expect(isBinaryFileName('draft.rtf')).toBe(false);
    });

    it('readFile preserves raw non-UTF8 binary bytes (ZIP header + high bytes) without corruption', async () => {
        // ZIP magic header PK\x03\x04 followed by invalid UTF-8 sequences 0xFF, 0xFE, 0x00, 0x80
        const rawZipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x80, 0xde, 0xad, 0xbe, 0xef]);
        const handle = createMockBinaryFileHandle('novel.docx', rawZipBytes, 1700000000000);

        const result = await adapter.readFile(handle);
        expect(result.isBinary).toBe(true);
        expect(result.content).toBe('');
        expect(result.binaryContent).toBeInstanceOf(ArrayBuffer);

        const readBytes = new Uint8Array(result.binaryContent!);
        expect(Array.from(readBytes)).toEqual(Array.from(rawZipBytes));
        expect(result.lastModified).toBe(1700000000000);
    });

    it('writeFile writes ArrayBuffer, Uint8Array, and Blob payloads while enforcing conflict checks', async () => {
        const initialBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
        const handle = createMockBinaryFileHandle('book.docx', initialBytes, 1700000000000);

        const updatedBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x01, 0x02, 0xff]);
        const writeRes = await adapter.writeFile(handle, updatedBytes.buffer, {
            expectedLastModified: 1700000000000,
        });

        expect(writeRes.success).toBe(true);
        expect(Array.from(handle._getBytes())).toEqual(Array.from(updatedBytes));

        // Simulate external binary edit on disk
        const externalBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x99]);
        handle._simulateExternalEdit(externalBytes, writeRes.newLastModified + 5000);

        await expect(
            adapter.writeFile(handle, new Uint8Array([0x00]), {
                expectedLastModified: writeRes.newLastModified,
            }, 'book.docx')
        ).rejects.toThrow(FileConflictError);

        // Disk bytes remain untouched
        expect(Array.from(handle._getBytes())).toEqual(Array.from(externalBytes));
    });

    it('inputToText and inputToArrayBuffer normalize string, Uint8Array, ArrayBuffer, and Blob inputs', async () => {
        const text = 'Hello World — Café';
        const encoded = new TextEncoder().encode(text);
        const blob = new Blob([encoded]);

        expect(await inputToText(text)).toBe(text);
        expect(await inputToText(encoded)).toBe(text);
        expect(await inputToText(encoded.buffer)).toBe(text);
        expect(await inputToText(blob)).toBe(text);

        const abFromText = await inputToArrayBuffer(text);
        expect(Array.from(new Uint8Array(abFromText))).toEqual(Array.from(encoded));

        const abFromUint8 = await inputToArrayBuffer(encoded);
        expect(Array.from(new Uint8Array(abFromUint8))).toEqual(Array.from(encoded));

        const abFromBlob = await inputToArrayBuffer(blob);
        expect(Array.from(new Uint8Array(abFromBlob))).toEqual(Array.from(encoded));
    });

    it('useWorkspaceStore opens, recovers drafts, and resolves conflicts for binary adapters alongside Markdown', async () => {
        // Register a mock binary adapter for .binwrite testing
        const mockBinaryAdapter: DocumentFormatAdapter = {
            id: 'mock-binary',
            name: 'MockBinary',
            extensions: ['.binwrite'],
            mimeType: 'application/octet-stream',
            isBinary: true,
            capabilities: {
                readable: true,
                writable: true,
                editable: true,
                preservesFormatting: true,
                preservesStructure: true,
                supportsImages: false,
                supportsTables: false,
            },
            fidelity: 'HIGH',
            import: async (input: FormatInputData): Promise<CanonicalDocument> => {
                const ab = await inputToArrayBuffer(input);
                const text = new TextDecoder().decode(ab);
                return {
                    type: 'document',
                    children: [
                        {
                            type: 'paragraph',
                            children: [{ type: 'text', text }],
                        },
                    ],
                };
            },
            export: async (doc: CanonicalDocument): Promise<Uint8Array> => {
                const text = doc.children
                    .map(b => b.children.map(c => (c.type === 'text' ? c.text : '')).join(''))
                    .join('\n');
                return new TextEncoder().encode(text);
            },
        };
        formatRegistry.register(mockBinaryAdapter);

        const initialBytes = new TextEncoder().encode('Binary Chapter 1');
        const binHandle = createMockBinaryFileHandle('chapter1.binwrite', initialBytes, 1000);

        // 1. Open binary tab cleanly
        await useWorkspaceStore.getState().openTab({
            path: 'chapter1.binwrite',
            name: 'chapter1.binwrite',
            handle: binHandle,
            parentHandle: null,
            isDirty: false,
        });

        let state = useWorkspaceStore.getState();
        expect(state.openTabs).toHaveLength(1);
        const firstTextNode = state.openTabs[0].canonicalContent?.children[0].children[0] as TextNode | undefined;
        expect(firstTextNode?.text).toBe('Binary Chapter 1');
        expect(state.openTabs[0].isDirty).toBe(false);

        // 2. Close tab, save a binary draft in DraftManager, and reopen to verify draft recovery prompt
        useWorkspaceStore.getState().closeTab('chapter1.binwrite');

        const draftDoc: CanonicalDocument = {
            type: 'document',
            children: [
                {
                    type: 'paragraph',
                    children: [{ type: 'text', text: 'Recovered Binary Chapter 1' }],
                },
            ],
        };
        await draftManager.saveDraft('chapter1.binwrite', JSON.stringify(draftDoc), 1000, {
            canonicalContent: draftDoc,
            isBinary: true,
        });

        await useWorkspaceStore.getState().openTab({
            path: 'chapter1.binwrite',
            name: 'chapter1.binwrite',
            handle: binHandle,
            parentHandle: null,
            isDirty: false,
        });

        state = useWorkspaceStore.getState();
        expect(state.pendingDraftRecovery).not.toBeNull();

        await useWorkspaceStore.getState().resolveDraftRecovery(true);
        state = useWorkspaceStore.getState();
        expect(state.pendingDraftRecovery).toBeNull();
        expect(state.openTabs[0].isDirty).toBe(true);
        const recoveredTextNode = state.openTabs[0].canonicalContent?.children[0].children[0] as TextNode | undefined;
        expect(recoveredTextNode?.text).toBe('Recovered Binary Chapter 1');

        // 3. Verify conflict overwrite writes binary bytes to disk handle
        const exportedBinary = await mockBinaryAdapter.export(draftDoc);
        useWorkspaceStore.getState().setPendingConflict({
            file: state.openTabs[0],
            currentContent: JSON.stringify(draftDoc),
            currentBinaryContent: typeof exportedBinary === 'string' ? undefined : exportedBinary,
            currentCanonicalContent: draftDoc,
            diskModified: 2000,
            expectedModified: 1000,
        });

        await useWorkspaceStore.getState().resolveConflictOverwrite();
        expect(new TextDecoder().decode(binHandle._getBytes())).toBe('Recovered Binary Chapter 1');
        expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
    });
});
