import { describe, it, expect, beforeEach } from 'vitest';
import { DraftManager, type DraftRecord } from '../DraftManager';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';

describe('DraftManager IndexedDB Operations', () => {
    let draftManager: DraftManager;

    beforeEach(async () => {
        draftManager = new DraftManager();
        // Clear all drafts in IndexedDB before each test
        const all = await draftManager.getAllDrafts();
        for (const draft of all) {
            await draftManager.clearDraft(draft.filePath);
        }
    });

    it('saves a draft and retrieves it successfully', async () => {
        const filePath = 'manuscript/Chapter 1.md';
        const content = '# Chapter One\n\nThe night was dark and stormy.';
        const baselineTimestamp = 1700000000000;

        await draftManager.saveDraft(filePath, content, baselineTimestamp);

        const retrieved = await draftManager.getDraft(filePath);
        expect(retrieved).not.toBeNull();
        expect(retrieved?.filePath).toBe(filePath);
        expect(retrieved?.content).toBe(content);
        expect(retrieved?.diskBaselineTimestamp).toBe(baselineTimestamp);
        expect(typeof retrieved?.timestamp).toBe('number');
        expect(retrieved?.timestamp).toBeGreaterThan(0);
    });

    it('returns null for non-existent drafts', async () => {
        const nonExistent = await draftManager.getDraft('untracked/file.md');
        expect(nonExistent).toBeNull();
    });

    it('overwrites previous draft on subsequent saves', async () => {
        const filePath = 'manuscript/Chapter 2.md';
        await draftManager.saveDraft(filePath, 'First version', 1000);
        await draftManager.saveDraft(filePath, 'Updated version', 1000);

        const retrieved = await draftManager.getDraft(filePath);
        expect(retrieved?.content).toBe('Updated version');
    });

    it('clears an existing draft', async () => {
        const filePath = 'manuscript/Chapter 3.md';
        await draftManager.saveDraft(filePath, 'Draft to delete', 1000);
        
        let retrieved = await draftManager.getDraft(filePath);
        expect(retrieved).not.toBeNull();

        await draftManager.clearDraft(filePath);

        retrieved = await draftManager.getDraft(filePath);
        expect(retrieved).toBeNull();
    });

    it('retrieves all drafts across multiple files', async () => {
        await draftManager.saveDraft('ch1.md', 'Content 1', 100);
        await draftManager.saveDraft('ch2.md', 'Content 2', 200);
        await draftManager.saveDraft('ch3.md', 'Content 3', 300);

        const all = await draftManager.getAllDrafts();
        expect(all.length).toBe(3);
        const paths = all.map(d => d.filePath);
        expect(paths).toContain('ch1.md');
        expect(paths).toContain('ch2.md');
        expect(paths).toContain('ch3.md');
    });

    it('handles clearDraft on non-existent file without throwing', async () => {
        await expect(draftManager.clearDraft('does-not-exist.md')).resolves.not.toThrow();
    });
});

describe('Dirty State & Recovery Integration Logic', () => {
    let draftManager: DraftManager;

    beforeEach(async () => {
        draftManager = new DraftManager();
        const all = await draftManager.getAllDrafts();
        for (const draft of all) {
            await draftManager.clearDraft(draft.filePath);
        }
        useWorkspaceStore.setState({
            openTabs: [],
            activeTabPath: null,
            pendingDraftRecovery: null,
        });
    });

    it('opening a file sets cleanSnapshot and isDirty to false', async () => {
        const diskContent = 'Original disk baseline content';
        const mockFile = {
            name: 'test.md',
            path: 'test.md',
            handle: {
                kind: 'file',
                getFile: async () => ({
                    text: async () => diskContent,
                    lastModified: 1700000000000,
                }),
            },
            parentHandle: null,
            isDirty: false,
        };

        await useWorkspaceStore.getState().openTab(mockFile);

        const state = useWorkspaceStore.getState();
        expect(state.openTabs.length).toBe(1);
        const tab = state.openTabs[0];
        expect(tab.isDirty).toBe(false);
        expect(tab.cleanSnapshot).toBe(diskContent);
        expect(tab.diskBaselineTimestamp).toBe(1700000000000);
        expect(state.pendingDraftRecovery).toBeNull();
    });

    it('reverting text back to disk baseline resets dirty state to false', () => {
        const diskContent = 'Hello world';
        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'doc.md',
                    name: 'doc.md',
                    handle: null,
                    parentHandle: null,
                    isDirty: false,
                    cleanSnapshot: diskContent,
                    diskBaselineTimestamp: 1000,
                }
            ],
            activeTabPath: 'doc.md',
        });

        // Simulate user typing
        let currentEditorContent: string = 'Hello world edited';
        const isDirtyAfterTyping = currentEditorContent !== diskContent;
        useWorkspaceStore.getState().markDirty('doc.md', isDirtyAfterTyping);
        expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(true);

        // Simulate user reverting/undoing
        currentEditorContent = 'Hello world';
        const isDirtyAfterRevert = currentEditorContent !== diskContent;
        useWorkspaceStore.getState().markDirty('doc.md', isDirtyAfterRevert);
        expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
    });

    it('triggers draft recovery prompt when opening file with differing unsaved draft', async () => {
        const diskContent = 'Baseline text on disk';
        const unsavedDraftContent = 'Unsaved draft text in browser';
        const filePath = 'chapter1.md';

        // Pre-populate IndexedDB draft
        await draftManager.saveDraft(filePath, unsavedDraftContent, 1700000000000);

        const mockFile = {
            name: 'chapter1.md',
            path: filePath,
            handle: {
                kind: 'file',
                getFile: async () => ({
                    text: async () => diskContent,
                    lastModified: 1700000000000,
                }),
            },
            parentHandle: null,
            isDirty: false,
        };

        await useWorkspaceStore.getState().openTab(mockFile);

        const state = useWorkspaceStore.getState();
        // File should not be opened directly in openTabs; pendingDraftRecovery should be set
        expect(state.openTabs.length).toBe(0);
        expect(state.pendingDraftRecovery).not.toBeNull();
        expect(state.pendingDraftRecovery?.draft.content).toBe(unsavedDraftContent);
        expect(state.pendingDraftRecovery?.diskContent).toBe(diskContent);
    });

    it('resolving recovery with "Restore Draft" loads draft content and marks isDirty true', async () => {
        const diskContent = 'Disk baseline';
        const draftRecord: DraftRecord = {
            filePath: 'draft.md',
            content: 'Restored draft content',
            timestamp: Date.now(),
            diskBaselineTimestamp: 1000,
        };

        useWorkspaceStore.setState({
            pendingDraftRecovery: {
                file: {
                    name: 'draft.md',
                    path: 'draft.md',
                    handle: null,
                    parentHandle: null,
                    isDirty: false,
                },
                draft: draftRecord,
                diskContent,
                diskTimestamp: 1000,
            }
        });

        await useWorkspaceStore.getState().resolveDraftRecovery(true);

        const state = useWorkspaceStore.getState();
        expect(state.pendingDraftRecovery).toBeNull();
        expect(state.openTabs.length).toBe(1);
        const restoredTab = state.openTabs[0];
        expect(restoredTab.isDirty).toBe(true);
        expect(restoredTab.cleanSnapshot).toBe(diskContent);
    });

    it('resolving recovery with "Discard Draft" deletes draft, loads disk baseline, and sets isDirty false', async () => {
        const diskContent = 'Disk baseline content';
        const filePath = 'discard-test.md';

        await draftManager.saveDraft(filePath, 'Emergency draft', 1000);

        useWorkspaceStore.setState({
            pendingDraftRecovery: {
                file: {
                    name: filePath,
                    path: filePath,
                    handle: null,
                    parentHandle: null,
                    isDirty: false,
                },
                draft: {
                    filePath,
                    content: 'Emergency draft',
                    timestamp: Date.now(),
                    diskBaselineTimestamp: 1000,
                },
                diskContent,
                diskTimestamp: 1000,
            }
        });

        await useWorkspaceStore.getState().resolveDraftRecovery(false);

        const state = useWorkspaceStore.getState();
        expect(state.pendingDraftRecovery).toBeNull();
        expect(state.openTabs.length).toBe(1);
        const loadedTab = state.openTabs[0];
        expect(loadedTab.isDirty).toBe(false);
        expect(loadedTab.cleanSnapshot).toBe(diskContent);

        // Draft should be cleared from IndexedDB
        const retrieved = await draftManager.getDraft(filePath);
        expect(retrieved).toBeNull();
    });

    it('saving to disk updates cleanSnapshot and resets isDirty', () => {
        useWorkspaceStore.setState({
            openTabs: [
                {
                    path: 'saved.md',
                    name: 'saved.md',
                    handle: null,
                    parentHandle: null,
                    isDirty: true,
                    cleanSnapshot: 'old content',
                    diskBaselineTimestamp: 1000,
                }
            ],
            activeTabPath: 'saved.md',
        });

        const newSavedContent = 'newly saved content';
        useWorkspaceStore.getState().updateCleanSnapshot('saved.md', newSavedContent, 2000);

        const state = useWorkspaceStore.getState();
        const tab = state.openTabs[0];
        expect(tab.isDirty).toBe(false);
        expect(tab.cleanSnapshot).toBe(newSavedContent);
        expect(tab.diskBaselineTimestamp).toBe(2000);
    });
});
