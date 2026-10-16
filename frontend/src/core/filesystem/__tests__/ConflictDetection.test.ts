import { describe, it, expect, beforeEach } from 'vitest';
import { BrowserFileSystemAdapter } from '../BrowserFileSystemAdapter';
import { FileConflictError } from '../FileConflictError';
import { useWorkspaceStore } from '../../../store/useWorkspaceStore';
import { draftManager } from '../../recovery/DraftManager';

const createMockFileHandle = (name: string, initialContent: string, initialTimestamp: number) => {
    let currentContent = initialContent;
    let currentTimestamp = initialTimestamp;

    return {
        name,
        kind: 'file' as const,
        getFile: async () => ({
            name,
            text: async () => currentContent,
            lastModified: currentTimestamp,
        }),
        createWritable: async () => {
            let buffer = '';
            return {
                write: async (chunk: string) => {
                    buffer += chunk;
                },
                close: async () => {
                    currentContent = buffer;
                    currentTimestamp = Date.now();
                },
            };
        },
        _simulateExternalEdit: (newContent: string, newTimestamp: number) => {
            currentContent = newContent;
            currentTimestamp = newTimestamp;
        },
        _getContent: () => currentContent,
        _getLastModified: () => currentTimestamp,
    };
};

const createMockDirectoryHandle = (name: string) => {
    const files = new Map<string, any>();
    return {
        name,
        kind: 'directory' as const,
        getFileHandle: async (fileName: string, options?: { create?: boolean }) => {
            if (files.has(fileName)) return files.get(fileName);
            if (options?.create) {
                const handle = createMockFileHandle(fileName, '', Date.now());
                files.set(fileName, handle);
                return handle;
            }
            throw new Error(`NotFoundError: ${fileName}`);
        },
        entries: async function* () {
            for (const [k, v] of files.entries()) {
                yield [k, v];
            }
        },
        _getFiles: () => files,
    };
};

describe('BrowserFileSystemAdapter Conflict Detection', () => {
    let adapter: BrowserFileSystemAdapter;

    beforeEach(() => {
        adapter = new BrowserFileSystemAdapter();
    });

    it('readFile returns file content and lastModified timestamp', async () => {
        const handle = createMockFileHandle('test.md', '# Hello', 1700000000000);
        const result = await adapter.readFile(handle);
        expect(result.content).toBe('# Hello');
        expect(result.lastModified).toBe(1700000000000);
    });

    it('writeFile succeeds when expectedLastModified matches disk timestamp', async () => {
        const initialTimestamp = 1700000000000;
        const handle = createMockFileHandle('chapter.md', 'Baseline', initialTimestamp);

        const result = await adapter.writeFile(handle, 'Updated content', {
            expectedLastModified: initialTimestamp,
        });

        expect(result.success).toBe(true);
        expect(handle._getContent()).toBe('Updated content');
        expect(result.newLastModified).toBeGreaterThan(initialTimestamp);
    });

    it('writeFile throws FileConflictError when disk timestamp is newer than expectedLastModified', async () => {
        const baselineTimestamp = 1700000000000;
        const handle = createMockFileHandle('chapter.md', 'Baseline', baselineTimestamp);

        // Simulate external modification (e.g. VS Code or Obsidian)
        const externalTimestamp = 1700000050000;
        handle._simulateExternalEdit('External edit', externalTimestamp);

        await expect(
            adapter.writeFile(handle, 'Conflicting writer edit', {
                expectedLastModified: baselineTimestamp,
            }, 'chapter.md')
        ).rejects.toThrow(FileConflictError);

        // Ensure disk content was NOT overwritten
        expect(handle._getContent()).toBe('External edit');
    });

    it('writeFile succeeds with force: true even if external timestamp is newer', async () => {
        const baselineTimestamp = 1700000000000;
        const handle = createMockFileHandle('chapter.md', 'Baseline', baselineTimestamp);

        const externalTimestamp = 1700000050000;
        handle._simulateExternalEdit('External edit', externalTimestamp);

        const result = await adapter.writeFile(handle, 'Forced overwrite', {
            expectedLastModified: baselineTimestamp,
            force: true,
        });

        expect(result.success).toBe(true);
        expect(handle._getContent()).toBe('Forced overwrite');
    });
});

describe('WorkspaceStore Conflict Resolution Workflows', () => {
    beforeEach(async () => {
        useWorkspaceStore.setState({
            openTabs: [],
            activeTabPath: null,
            pendingConflict: null,
            pendingDraftRecovery: null,
        });
        const all = await draftManager.getAllDrafts();
        for (const draft of all) {
            await draftManager.clearDraft(draft.filePath);
        }
    });

    it('resolveConflictSaveAsCopy creates conflict copy and preserves disk file', async () => {
        const parentDir = createMockDirectoryHandle('root');
        const originalFileHandle = createMockFileHandle('story.md', 'External content', 2000);
        parentDir._getFiles().set('story.md', originalFileHandle);

        const editorContent = 'My precious unsaved prose';
        await draftManager.saveDraft('story.md', editorContent, 1000);

        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'story.md',
                    name: 'story.md',
                    handle: originalFileHandle,
                    parentHandle: parentDir,
                    isDirty: true,
                    cleanSnapshot: 'Original content',
                    diskBaselineTimestamp: 1000,
                    loadedLastModified: 1000,
                }
            ],
            activeTabPath: 'story.md',
            pendingConflict: {
                file: {
                    path: 'story.md',
                    name: 'story.md',
                    handle: originalFileHandle,
                    parentHandle: parentDir,
                    isDirty: true,
                },
                currentContent: editorContent,
                diskModified: 2000,
                expectedModified: 1000,
            }
        });

        await useWorkspaceStore.getState().resolveConflictSaveAsCopy();

        const state = useWorkspaceStore.getState();
        expect(state.pendingConflict).toBeNull();
        expect(state.openTabs.length).toBe(1);

        const activeTab = state.openTabs[0];
        expect(activeTab.name).toMatch(/^story\.conflict-\d+\.md$/);
        expect(activeTab.isDirty).toBe(false);

        // Original file on disk remains untouched
        expect(originalFileHandle._getContent()).toBe('External content');

        // Original draft was cleared
        const draft = await draftManager.getDraft('story.md');
        expect(draft).toBeNull();
    });

    it('resolveConflictReloadDisk discards local changes and loads fresh disk version', async () => {
        const fileHandle = createMockFileHandle('novel.md', 'Fresh external disk content', 3000);
        await draftManager.saveDraft('novel.md', 'Unsaved local edit', 1000);

        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'novel.md',
                    name: 'novel.md',
                    handle: fileHandle,
                    parentHandle: null,
                    isDirty: true,
                    cleanSnapshot: 'Old baseline',
                    diskBaselineTimestamp: 1000,
                    loadedLastModified: 1000,
                }
            ],
            activeTabPath: 'novel.md',
            pendingConflict: {
                file: {
                    path: 'novel.md',
                    name: 'novel.md',
                    handle: fileHandle,
                    parentHandle: null,
                    isDirty: true,
                },
                currentContent: 'Unsaved local edit',
                diskModified: 3000,
                expectedModified: 1000,
            }
        });

        await useWorkspaceStore.getState().resolveConflictReloadDisk();

        const state = useWorkspaceStore.getState();
        expect(state.pendingConflict).toBeNull();
        expect(state.openTabs.length).toBe(1);

        const tab = state.openTabs[0];
        expect(tab.isDirty).toBe(false);
        expect(tab.cleanSnapshot).toBe('Fresh external disk content');
        expect(tab.loadedLastModified).toBe(3000);

        // Draft was cleared
        const draft = await draftManager.getDraft('novel.md');
        expect(draft).toBeNull();
    });

    it('resolveConflictOverwrite forces write to disk and marks clean', async () => {
        const fileHandle = createMockFileHandle('scene.md', 'External edit', 3000);
        const myContent = 'Authoritative editor content';
        await draftManager.saveDraft('scene.md', myContent, 1000);

        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'scene.md',
                    name: 'scene.md',
                    handle: fileHandle,
                    parentHandle: null,
                    isDirty: true,
                    cleanSnapshot: 'Old baseline',
                    diskBaselineTimestamp: 1000,
                    loadedLastModified: 1000,
                }
            ],
            activeTabPath: 'scene.md',
            pendingConflict: {
                file: {
                    path: 'scene.md',
                    name: 'scene.md',
                    handle: fileHandle,
                    parentHandle: null,
                    isDirty: true,
                },
                currentContent: myContent,
                diskModified: 3000,
                expectedModified: 1000,
            }
        });

        await useWorkspaceStore.getState().resolveConflictOverwrite();

        const state = useWorkspaceStore.getState();
        expect(state.pendingConflict).toBeNull();

        const tab = state.openTabs[0];
        expect(tab.isDirty).toBe(false);
        expect(tab.cleanSnapshot).toBe(myContent);
        expect(fileHandle._getContent()).toBe(myContent);

        // Draft was cleared
        const draft = await draftManager.getDraft('scene.md');
        expect(draft).toBeNull();
    });
});
