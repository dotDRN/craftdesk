import { apiClient } from '../../api/client';
import { sanitizeSnapshotToPlainText } from '../../features/formats/CanonicalDocument';

const INDEXABLE_EXTENSIONS = [
    '.md',
    '.markdown',
    '.txt',
    '.docx',
    '.rtf',
    '.html',
    '.htm',
    '.fountain',
];

export function isIndexableFilename(filename: string): boolean {
    const lower = filename.toLowerCase();
    return INDEXABLE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export interface ProjectInfo {
    id: string;
    name: string;
    root_folder_name: string;
    workspace_path?: string | null;
    system_instructions: string;
    created_at: number;
    updated_at: number;
    document_count?: number;
    memory_count?: number;
    conversation_count?: number;
}

export interface RetrievedChunkPayload {
    chunk_id: number;
    project_id: string;
    document_id: string;
    relative_path: string;
    filename: string;
    chunk_index: number;
    heading_breadcrumb: string;
    content: string;
    start_char_offset: number;
    end_char_offset: number;
    token_count: number;
    bm25_score: float;
    context_citation: string;
}

export interface RetrievedMemoryPayload {
    id: string;
    category: string;
    subject: string;
    content: string;
    authority: string;
    priority?: 'always_on' | 'retrievable' | string;
    status: string;
    source_type: string;
}

export interface RetrievalResponse {
    query: string;
    total_matches: number;
    retrieval_mode?: string;
    chunks: RetrievedChunkPayload[];
    memories: RetrievedMemoryPayload[];
}

export interface FileManifestEntry {
    relative_path: string;
    last_modified_ms: number;
    content_hash?: string;
}

export interface StorageOverviewDatabase {
    db_bytes: number;
    wal_bytes: number;
    shm_bytes: number;
    total_bytes: number;
    is_in_memory: boolean;
}

export interface StorageOverviewProjectItem {
    id: string;
    name: string;
    root_folder_name: string;
    workspace_path?: string | null;
    created_at: number;
    updated_at: number;
    document_count: number;
    chunk_count: number;
    conversation_count: number;
    message_count: number;
    memory_count: number;
    pin_count: number;
    estimated_bytes: number;
}

export interface StorageOverviewResponse {
    database: StorageOverviewDatabase;
    global_counts: {
        projects: number;
        conversations: number;
        messages: number;
        memories: number;
        pins: number;
        documents: number;
        chunks: number;
        usage_logs: number;
        providers: number;
    };
    projects: StorageOverviewProjectItem[];
}

export interface ContextHealthWarning {
    code: string;
    severity: 'high' | 'medium' | 'low';
    title: string;
    detail: string;
    action: string;
}

export interface ProjectStorageResponse {
    project: {
        id: string;
        name: string;
        root_folder_name: string;
        workspace_path?: string | null;
        has_system_instructions: boolean;
        system_instructions_chars: number;
        created_at: number;
        updated_at: number;
    };
    summary: {
        total_estimated_bytes: number;
        context_window: number;
        conversations_count: number;
        messages_count: number;
        rolling_summaries_count: number;
        old_conversations_count: number;
        memories_active_count: number;
        memories_always_on_count: number;
        memories_archived_count: number;
        pins_count: number;
        pins_orphaned_count: number;
        pins_estimated_tokens: number;
        pins_context_percent: number;
        documents_count: number;
        chunks_count: number;
        embedded_chunks_count: number;
        embeddings_bytes: number;
        context_health: {
            status: 'healthy' | 'attention' | 'bloated';
            warnings: ContextHealthWarning[];
        };
    };
    conversations: Array<{
        id: string;
        title: string;
        message_count: number;
        has_rolling_summary: boolean;
        rolling_summary_chars: number;
        summarized_up_to_seq: number;
        created_at: number;
        updated_at: number;
        estimated_bytes: number;
    }>;
    memories: Array<{
        id: string;
        category: string;
        subject: string;
        content: string;
        authority: string;
        priority: 'always_on' | 'retrievable' | string;
        status: string;
        source_type: string;
        supersedes_id?: string | null;
        has_embedding: boolean;
        conflict_with_ids: string[];
        created_at: number;
        updated_at: number;
        estimated_bytes: number;
    }>;
    pins: Array<{
        id: string;
        relative_path: string;
        is_external: boolean;
        is_orphaned: boolean;
        estimated_tokens: number;
        estimated_bytes: number;
        created_at: number;
    }>;
    documents: Array<{
        id: string;
        relative_path: string;
        filename: string;
        format_ext: string;
        word_count: number;
        chunk_count: number;
        embedded_chunk_count: number;
        has_summary: boolean;
        summary_text: string;
        indexed_at: number;
        estimated_bytes: number;
        embeddings_bytes: number;
    }>;
}

export interface CompactDatabaseResponse {
    bytes_before: number;
    bytes_after: number;
    reclaimed_bytes: number;
    skipped_in_memory: boolean;
}

export interface ClearProjectStorageResponse {
    success: boolean;
    project_id: string;
    cleared_targets: string[];
    counts: Record<string, number>;
    compaction?: CompactDatabaseResponse | null;
}

type float = number;

export async function computeSHA256(text: string): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
        const encoder = new TextEncoder();
        const data = encoder.encode(text);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback simple hash for non-crypto environments
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
        hash = (hash << 5) - hash + text.charCodeAt(i);
        hash |= 0;
    }
    return Math.abs(hash).toString(16);
}

export class WorkspaceIndexSync {
    private currentProjectId: string | null = null;
    private projectGeneration = 0;
    private listeners = new Set<() => void>();

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    notifyChange(): void {
        for (const listener of this.listeners) {
            try {
                listener();
            } catch {
                // Ignore subscriber callback errors
            }
        }
    }

    getProjectGeneration(): number {
        return this.projectGeneration;
    }

    bumpProjectGeneration(): number {
        this.projectGeneration += 1;
        return this.projectGeneration;
    }

    getCurrentProjectId(): string | null {
        return this.currentProjectId;
    }

    setCurrentProjectId(id: string | null): void {
        if (this.currentProjectId !== id) {
            this.projectGeneration += 1;
        }
        this.currentProjectId = id;
        this.notifyChange();
    }

    async listProjects(): Promise<{ projects: ProjectInfo[] }> {
        return (await apiClient.get('/projects')) as { projects: ProjectInfo[] };
    }

    async deleteProject(projectId: string): Promise<boolean> {
        try {
            await apiClient.delete(`/projects/${encodeURIComponent(projectId)}`);
            if (this.currentProjectId === projectId) {
                this.setCurrentProjectId(null);
            }
            return true;
        } catch {
            return false;
        }
    }

    async resolveProject(
        name: string,
        rootFolderName: string,
        workspacePath?: string | null
    ): Promise<ProjectInfo> {
        const payload = {
            name,
            root_folder_name: rootFolderName,
            workspace_path: workspacePath || undefined,
        };
        const proj = (await apiClient.post('/projects/resolve', payload)) as ProjectInfo;
        this.setCurrentProjectId(proj.id);
        return proj;
    }

    async checkManifest(
        projectId: string,
        entries: FileManifestEntry[],
        deleteMissing = false
    ): Promise<{
        stale_or_missing_paths: string[];
        up_to_date_count: number;
        deleted_paths: string[];
    }> {
        return (await apiClient.post(`/projects/${projectId}/index/check`, {
            files: entries,
            delete_missing: deleteMissing,
        })) as {
            stale_or_missing_paths: string[];
            up_to_date_count: number;
            deleted_paths: string[];
        };
    }

    async syncDocument(
        projectId: string,
        relativePath: string,
        filename: string,
        content: string,
        lastModifiedMs?: number,
        triggerAbstract = false
    ): Promise<{ success: boolean; document_id: string; chunk_count: number; word_count: number; changed?: boolean }> {
        const dotIndex = filename.lastIndexOf('.');
        const formatExt = dotIndex !== -1 ? filename.substring(dotIndex).toLowerCase() : '.md';
        const cleanContent = sanitizeSnapshotToPlainText(content);

        return (await apiClient.post(`/projects/${projectId}/index/sync-document`, {
            relative_path: relativePath,
            filename,
            format_ext: formatExt,
            content: cleanContent,
            last_modified_ms: lastModifiedMs ?? Date.now(),
            trigger_abstract: triggerAbstract,
        })) as { success: boolean; document_id: string; chunk_count: number; word_count: number; changed?: boolean };
    }

    async deleteDocument(projectId: string, relativePath: string): Promise<boolean> {
        try {
            await apiClient.delete(
                `/projects/${projectId}/index/document?relative_path=${encodeURIComponent(relativePath)}`
            );
            return true;
        } catch {
            return false;
        }
    }

    async retrieve(
        projectId: string,
        query: string,
        options?: {
            topK?: number;
            activeDocPath?: string;
            selectionStart?: number;
            selectionEnd?: number;
        }
    ): Promise<RetrievalResponse> {
        return (await apiClient.post(`/projects/${projectId}/retrieve`, {
            query,
            top_k: options?.topK ?? 8,
            active_doc_path: options?.activeDocPath,
            active_selection_start: options?.selectionStart,
            active_selection_end: options?.selectionEnd,
        })) as RetrievalResponse;
    }

    async embedProject(
        projectId: string,
        model = 'nomic-embed-text'
    ): Promise<{ success: boolean; embedded_chunks: number; model: string }> {
        return (await apiClient.post(`/projects/${projectId}/index/embed`, {
            model,
        })) as { success: boolean; embedded_chunks: number; model: string };
    }

    async upsertMemory(
        projectId: string,
        category: string,
        subject: string,
        content: string,
        authority = 'user_confirmed',
        priority?: 'always_on' | 'retrievable'
    ): Promise<RetrievedMemoryPayload> {
        const res = (await apiClient.post(`/projects/${projectId}/memories`, {
            category,
            subject,
            content,
            authority,
            ...(priority ? { priority } : {}),
        })) as RetrievedMemoryPayload;
        this.notifyChange();
        return res;
    }

    async listMemories(
        projectId: string
    ): Promise<{ memories: RetrievedMemoryPayload[] }> {
        return (await apiClient.get(`/projects/${projectId}/memories`)) as {
            memories: RetrievedMemoryPayload[];
        };
    }

    async deleteMemory(projectId: string, memoryId: string): Promise<boolean> {
        try {
            await apiClient.delete(`/projects/${projectId}/memories/${encodeURIComponent(memoryId)}`);
            this.notifyChange();
            return true;
        } catch {
            return false;
        }
    }

    async upsertPin(
        projectId: string,
        relativePath: string,
        isExternal = false,
        externalContent?: string
    ): Promise<{ id: string; relative_path: string }> {
        return (await apiClient.post(`/projects/${projectId}/pins`, {
            relative_path: relativePath,
            is_external: isExternal,
            external_content: externalContent,
        })) as { id: string; relative_path: string };
    }

    async listPins(projectId: string): Promise<{
        pins: Array<{
            id: string;
            relative_path: string;
            is_external: boolean;
            external_content?: string | null;
        }>;
    }> {
        return (await apiClient.get(`/projects/${projectId}/pins`)) as {
            pins: Array<{
                id: string;
                relative_path: string;
                is_external: boolean;
                external_content?: string | null;
            }>;
        };
    }

    async deletePin(projectId: string, relativePath: string): Promise<boolean> {
        try {
            await apiClient.delete(
                `/projects/${projectId}/pins?relative_path=${encodeURIComponent(relativePath)}`
            );
            return true;
        } catch {
            return false;
        }
    }

    async getStorageOverview(): Promise<StorageOverviewResponse> {
        return (await apiClient.get('/storage/overview')) as StorageOverviewResponse;
    }

    async compactDatabase(): Promise<CompactDatabaseResponse> {
        return (await apiClient.post('/storage/compact', {})) as CompactDatabaseResponse;
    }

    async pruneUsageLogs(olderThanDays?: number): Promise<{ success: boolean; deleted_count: number }> {
        const query =
            olderThanDays !== undefined ? `?older_than_days=${encodeURIComponent(olderThanDays)}` : '';
        return (await apiClient.delete(`/storage/usage-logs${query}`)) as {
            success: boolean;
            deleted_count: number;
        };
    }

    async getProjectStorage(projectId: string): Promise<ProjectStorageResponse> {
        return (await apiClient.get(
            `/projects/${encodeURIComponent(projectId)}/storage`
        )) as ProjectStorageResponse;
    }

    async clearProjectStorage(
        projectId: string,
        targets: string[],
        options?: { olderThanDays?: number; compactAfter?: boolean }
    ): Promise<ClearProjectStorageResponse> {
        return (await apiClient.post(
            `/projects/${encodeURIComponent(projectId)}/storage/clear`,
            {
                targets,
                older_than_days: options?.olderThanDays ?? 30,
                compact_after: options?.compactAfter ?? false,
            }
        )) as ClearProjectStorageResponse;
    }

    async updateMemory(
        projectId: string,
        memoryId: string,
        patch: {
            content?: string;
            priority?: 'always_on' | 'retrievable';
            status?: 'active' | 'superseded' | 'rejected';
            authority?: string;
        }
    ): Promise<RetrievedMemoryPayload> {
        const res = (await apiClient.patch(
            `/projects/${encodeURIComponent(projectId)}/memories/${encodeURIComponent(memoryId)}`,
            patch
        )) as RetrievedMemoryPayload;
        this.notifyChange();
        return res;
    }

    async deleteConversation(conversationId: string, projectId?: string): Promise<boolean> {
        try {
            const q = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
            await apiClient.delete(`/conversations/${encodeURIComponent(conversationId)}${q}`);
            this.notifyChange();
            return true;
        } catch {
            return false;
        }
    }

    async resetConversationSummary(conversationId: string, projectId?: string): Promise<boolean> {
        try {
            const q = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
            await apiClient.delete(
                `/conversations/${encodeURIComponent(conversationId)}/summary${q}`
            );
            this.notifyChange();
            return true;
        } catch {
            return false;
        }
    }

    async syncWorkspaceTree(
        projectId: string,
        rootFolder: { children?: any[] } | null,
        readFileFn: (file: any) => Promise<{ content: string; lastModified: number } | null>
    ): Promise<void> {
        if (!projectId || !rootFolder || !Array.isArray(rootFolder.children)) return;

        const indexableFiles: any[] = [];
        const walk = (nodes: any[]) => {
            for (const node of nodes) {
                if (node && Array.isArray(node.children)) {
                    walk(node.children);
                } else if (node && typeof node.name === 'string') {
                    if (isIndexableFilename(node.name)) {
                        indexableFiles.push(node);
                    }
                }
            }
        };
        walk(rootFolder.children);
        if (indexableFiles.length === 0) return;

        const startGen = this.projectGeneration;
        try {
            const readCache = new Map<string, { content: string; lastModified: number }>();
            const manifestEntries: FileManifestEntry[] = [];

            for (const file of indexableFiles) {
                if (this.projectGeneration !== startGen || this.currentProjectId !== projectId) return;
                try {
                    const readRes = await readFileFn(file);
                    if (readRes && typeof readRes.content === 'string') {
                        const cleanText = sanitizeSnapshotToPlainText(readRes.content);
                        readCache.set(file.path, {
                            content: cleanText,
                            lastModified: readRes.lastModified || file.loadedLastModified || Date.now(),
                        });
                        const contentHash = await computeSHA256(cleanText);
                        manifestEntries.push({
                            relative_path: file.path,
                            last_modified_ms: readRes.lastModified || file.loadedLastModified || 0,
                            content_hash: contentHash,
                        });
                        continue;
                    }
                } catch {
                    // Fallback to metadata-only manifest entry if pre-read fails
                }
                manifestEntries.push({
                    relative_path: file.path,
                    last_modified_ms: file.loadedLastModified || 0,
                });
            }

            if (this.projectGeneration !== startGen || this.currentProjectId !== projectId) return;
            const checkRes = await this.checkManifest(projectId, manifestEntries, true);
            if (this.projectGeneration !== startGen || this.currentProjectId !== projectId) return;

            const staleSet = new Set(checkRes.stale_or_missing_paths || []);
            const filesToSync = indexableFiles.filter((f) => staleSet.has(f.path));

            let syncedAny = false;
            for (const file of filesToSync) {
                if (this.projectGeneration !== startGen || this.currentProjectId !== projectId) return;
                try {
                    const cached = readCache.get(file.path) ?? (await readFileFn(file));
                    if (cached && cached.content && cached.content.trim().length > 0) {
                        await this.syncDocument(
                            projectId,
                            file.path,
                            file.name,
                            cached.content,
                            cached.lastModified
                        );
                        syncedAny = true;
                    }
                } catch {
                    // Continue syncing remaining files on individual read failure
                }
            }

            if (syncedAny && this.projectGeneration === startGen && this.currentProjectId === projectId) {
                this.embedProject(projectId).catch(() => {});
            }
        } catch {
            // Ignore background manifest errors
        }
    }
}

export const workspaceIndexSync = new WorkspaceIndexSync();
