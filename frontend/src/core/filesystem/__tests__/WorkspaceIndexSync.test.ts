import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    WorkspaceIndexSync,
    computeSHA256,
} from '../WorkspaceIndexSync';
import { apiClient } from '../../../api/client';

describe('WorkspaceIndexSync', () => {
    let syncService: WorkspaceIndexSync;

    beforeEach(() => {
        vi.restoreAllMocks();
        window.localStorage.clear();
        syncService = new WorkspaceIndexSync();
    });

    it('computes deterministic SHA-256 hash', async () => {
        const hash1 = await computeSHA256('Hello World');
        const hash2 = await computeSHA256('Hello World');
        const hash3 = await computeSHA256('Different Content');

        expect(hash1).toBe(hash2);
        expect(hash1).not.toBe(hash3);
        expect(hash1.length).toBe(64); // SHA-256 hex string
    });

    it('resolves project and stores active project ID in memory without global localStorage bleed', async () => {
        const mockProject = {
            id: 'proj-123',
            name: 'SciFi Epic',
            root_folder_name: 'SciFi',
            workspace_path: 'D:/Novels/SciFi',
            system_instructions: '',
            created_at: 1000,
            updated_at: 1000,
        };

        const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue(mockProject);

        const result = await syncService.resolveProject('SciFi Epic', 'SciFi', 'D:/Novels/SciFi');

        expect(postSpy).toHaveBeenCalledWith('/projects/resolve', {
            name: 'SciFi Epic',
            root_folder_name: 'SciFi',
            workspace_path: 'D:/Novels/SciFi',
        });
        expect(result.id).toBe('proj-123');
        expect(syncService.getCurrentProjectId()).toBe('proj-123');
        expect(window.localStorage.getItem('writing-studio:active-project-id')).toBeNull();

        syncService.setCurrentProjectId(null);
        expect(syncService.getCurrentProjectId()).toBeNull();
    });

    it('syncs document content and format extension to backend index', async () => {
        const mockSyncResponse = {
            success: true,
            document_id: 'doc-456',
            chunk_count: 3,
            word_count: 450,
        };

        const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue(mockSyncResponse);

        const res = await syncService.syncDocument(
            'proj-123',
            'Chapters/01.md',
            '01.md',
            '# Chapter 1\nContent',
            5000
        );

        expect(postSpy).toHaveBeenCalledWith('/projects/proj-123/index/sync-document', {
            relative_path: 'Chapters/01.md',
            filename: '01.md',
            format_ext: '.md',
            content: '# Chapter 1\nContent',
            last_modified_ms: 5000,
            trigger_abstract: false,
        });
        expect(res.chunk_count).toBe(3);
    });

    it('queries FTS5 retrieval endpoint with query and active document filters', async () => {
        const mockRetrieveResponse = {
            query: 'crimson sails',
            total_matches: 1,
            chunks: [
                {
                    chunk_id: 1,
                    project_id: 'proj-123',
                    document_id: 'doc-456',
                    relative_path: 'Chapters/01.md',
                    filename: '01.md',
                    chunk_index: 0,
                    heading_breadcrumb: 'Chapter 1',
                    content: 'Mara saw the crimson sails.',
                    start_char_offset: 0,
                    end_char_offset: 30,
                    token_count: 10,
                    bm25_score: -1.2,
                    context_citation: '[Chapters/01.md | Chapter 1]',
                },
            ],
            memories: [],
        };

        const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue(mockRetrieveResponse);

        const res = await syncService.retrieve('proj-123', 'crimson sails', {
            topK: 5,
            activeDocPath: 'Chapters/02.md',
        });

        expect(postSpy).toHaveBeenCalledWith('/projects/proj-123/retrieve', {
            query: 'crimson sails',
            top_k: 5,
            active_doc_path: 'Chapters/02.md',
            active_selection_start: undefined,
            active_selection_end: undefined,
        });
        expect(res.total_matches).toBe(1);
        expect(res.chunks[0].context_citation).toBe('[Chapters/01.md | Chapter 1]');
    });
});
