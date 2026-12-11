import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DocumentTabBar } from '../DocumentTabBar';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 5: Multi-Format Export Modal & PDF/Print Support', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.restoreAllMocks();
        useUIStore.getState().resetUILayout();
        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'Chapter 1.md',
                    name: 'Chapter 1.md',
                    handle: {} as any,
                    parentHandle: {} as any,
                    isDirty: false,
                    canonicalContent: {
                        type: 'document',
                        children: [
                            {
                                type: 'heading',
                                level: 1,
                                children: [{ type: 'text', text: 'Chapter 1' }],
                            },
                            {
                                type: 'paragraph',
                                children: [{ type: 'text', text: 'Export test paragraph.' }],
                            },
                        ],
                    },
                },
            ],
            activeTabPath: 'Chapter 1.md',
            loading: false,
            error: null,
        });

        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        delete (window as any).showSaveFilePicker;
    });

    it('opens ExportModal from DocumentTabBar and displays all 6 export formats (.docx, .md, .rtf, .html, .txt, .pdf)', async () => {
        await act(async () => {
            root.render(<DocumentTabBar />);
        });

        const exportBtn = container.querySelector('[data-testid="export-document-btn"]') as HTMLButtonElement;
        expect(exportBtn).not.toBeNull();

        await act(async () => {
            exportBtn.click();
        });

        const modal = container.querySelector('[data-testid="export-modal"]');
        expect(modal).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-docx"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-md"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-rtf"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-html"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-txt"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="export-format-pdf"]')).not.toBeNull();
    });

    it('exports binary .docx container via showSaveFilePicker when Word Document is selected', async () => {
        let writtenPayload: any = null;
        let resolveWriteDone!: () => void;
        const writeDone = new Promise<void>((resolve) => {
            resolveWriteDone = resolve;
        });

        (window as any).showSaveFilePicker = vi.fn().mockResolvedValue({
            name: 'Chapter 1.docx',
            createWritable: async () => ({
                write: async (data: any) => {
                    writtenPayload = data;
                },
                close: async () => {
                    resolveWriteDone();
                },
                abort: async () => {},
            }),
        });

        await act(async () => {
            root.render(<DocumentTabBar />);
        });

        const exportBtn = container.querySelector('[data-testid="export-document-btn"]') as HTMLButtonElement;
        await act(async () => {
            exportBtn.click();
        });

        const docxOption = container.querySelector('[data-testid="export-format-docx"]') as HTMLButtonElement;
        await act(async () => {
            docxOption.click();
        });

        const confirmBtn = container.querySelector('[data-testid="export-confirm-btn"]') as HTMLButtonElement;
        await act(async () => {
            confirmBtn.click();
            await writeDone;
        });

        expect((window as any).showSaveFilePicker).toHaveBeenCalledTimes(1);
        expect(writtenPayload).toBeInstanceOf(Uint8Array);
        expect(writtenPayload[0]).toBe(0x50); // 'P'
        expect(writtenPayload[1]).toBe(0x4b); // 'K'
        expect(container.querySelector('[data-testid="export-modal"]')).toBeNull();
    });

    it('exports valid RTF 1.5 document when Rich Text Format (.rtf) is selected', async () => {
        let writtenPayload: any = null;
        (window as any).showSaveFilePicker = vi.fn().mockResolvedValue({
            name: 'Chapter 1.rtf',
            createWritable: async () => ({
                write: async (data: any) => {
                    writtenPayload = data;
                },
                close: async () => {},
                abort: async () => {},
            }),
        });

        await act(async () => {
            root.render(<DocumentTabBar />);
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-document-btn"]') as HTMLButtonElement).click();
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-format-rtf"]') as HTMLButtonElement).click();
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-confirm-btn"]') as HTMLButtonElement).click();
        });

        expect(typeof writtenPayload).toBe('string');
        expect(writtenPayload).toMatch(/^\{\\rtf1\\ansi/);
        expect(writtenPayload).toContain('Export test paragraph.');
    });

    it('triggers window.print() when PDF / Print (.pdf) option is confirmed', async () => {
        vi.useFakeTimers();
        const printSpy = vi.fn();
        window.print = printSpy;

        await act(async () => {
            root.render(<DocumentTabBar />);
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-document-btn"]') as HTMLButtonElement).click();
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-format-pdf"]') as HTMLButtonElement).click();
        });

        await act(async () => {
            (container.querySelector('[data-testid="export-confirm-btn"]') as HTMLButtonElement).click();
            vi.advanceTimersByTime(100);
        });

        expect(printSpy).toHaveBeenCalledTimes(1);
        expect(container.querySelector('[data-testid="export-modal"]')).toBeNull();
        vi.useRealTimers();
    });
});
