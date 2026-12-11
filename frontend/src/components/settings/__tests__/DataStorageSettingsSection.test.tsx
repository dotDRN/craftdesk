import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DataStorageSettingsSection } from '../sections/DataStorageSettingsSection';
import { apiClient } from '../../../api/client';
import { workspaceIndexSync } from '../../../core/filesystem/WorkspaceIndexSync';
import { useChatStore } from '../../../stores/useChatStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useToastStore } from '../../../stores/useToastStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function flushAsyncRender(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe('DataStorageSettingsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleOverview = {
    database: {
      db_bytes: 204800,
      wal_bytes: 4096,
      shm_bytes: 0,
      total_bytes: 208896,
      is_in_memory: false,
    },
    global_counts: {
      projects: 1,
      conversations: 2,
      messages: 12,
      memories: 3,
      pins: 2,
      documents: 1,
      chunks: 4,
      usage_logs: 5,
      providers: 1,
    },
    projects: [
      {
        id: 'proj-1',
        name: 'Starlight Novel',
        root_folder_name: 'starlight',
        workspace_path: '/tmp/starlight',
        created_at: 1000,
        updated_at: Date.now(),
        document_count: 1,
        chunk_count: 4,
        conversation_count: 2,
        message_count: 12,
        memory_count: 3,
        pin_count: 2,
        estimated_bytes: 40960,
      },
    ],
  };

  const sampleProjectStorage = {
    project: {
      id: 'proj-1',
      name: 'Starlight Novel',
      root_folder_name: 'starlight',
      workspace_path: '/tmp/starlight',
      has_system_instructions: false,
      system_instructions_chars: 0,
      created_at: 1000,
      updated_at: Date.now(),
    },
    summary: {
      total_estimated_bytes: 40960,
      context_window: 12288,
      conversations_count: 2,
      messages_count: 12,
      rolling_summaries_count: 1,
      old_conversations_count: 1,
      memories_active_count: 2,
      memories_always_on_count: 1,
      memories_archived_count: 1,
      pins_count: 2,
      pins_orphaned_count: 1,
      pins_estimated_tokens: 1200,
      pins_context_percent: 9.8,
      documents_count: 1,
      chunks_count: 4,
      embedded_chunks_count: 4,
      embeddings_bytes: 6144,
      context_health: {
        status: 'attention' as const,
        warnings: [
          {
            code: 'pins_orphaned',
            severity: 'medium' as const,
            title: '1 orphaned workspace pin(s)',
            detail: 'Pinned workspace files no longer exist in the project search index.',
            action: 'pins_orphaned',
          },
        ],
      },
    },
    conversations: [
      {
        id: 'conv-1',
        title: 'Chapter 1 Outline',
        message_count: 8,
        has_rolling_summary: true,
        rolling_summary_chars: 240,
        summarized_up_to_seq: 4,
        created_at: Date.now() - 86_400_000,
        updated_at: Date.now(),
        estimated_bytes: 2048,
      },
    ],
    memories: [
      {
        id: 'mem-1',
        category: 'character',
        subject: 'Elena',
        content: 'Elena carries a silver compass.',
        authority: 'user_confirmed',
        priority: 'always_on',
        status: 'active',
        source_type: 'manual',
        has_embedding: true,
        conflict_with_ids: [],
        created_at: Date.now(),
        updated_at: Date.now(),
        estimated_bytes: 128,
      },
    ],
    pins: [
      {
        id: 'pin-1',
        relative_path: 'missing/old.md',
        is_external: false,
        is_orphaned: true,
        estimated_tokens: 300,
        estimated_bytes: 1200,
        created_at: Date.now(),
      },
    ],
    documents: [
      {
        id: 'doc-1',
        relative_path: 'ch1.md',
        filename: 'ch1.md',
        format_ext: '.md',
        word_count: 500,
        chunk_count: 4,
        embedded_chunk_count: 4,
        has_summary: true,
        summary_text: 'Opening scene in the citadel.',
        indexed_at: Date.now(),
        estimated_bytes: 3000,
        embeddings_bytes: 6144,
      },
    ],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage?.clear();
    workspaceIndexSync.setCurrentProjectId('proj-1');
    useToastStore.setState({ toasts: [] });
    useChatStore.setState({
      activeProjectId: 'proj-1',
      conversations: [
        {
          id: 'conv-1',
          title: 'Chapter 1 Outline',
          messages: [{ id: 'm1', role: 'user', content: 'Hi', timestamp: 1 }],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      activeConversationId: 'conv-1',
      messages: [{ id: 'm1', role: 'user', content: 'Hi', timestamp: 1 }],
    });
    useContextStore.setState({
      attachedFiles: [
        {
          path: 'missing/old.md',
          name: 'old.md',
          content: 'stale',
          charCount: 5,
          estimatedTokens: 2,
          scope: 'permanent',
        },
      ],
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
  });

  it('renders storage overview, health warnings, and executes Refresh AI Brain with confirmation and store sync', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
      if (endpoint === '/storage/overview') return sampleOverview;
      if (endpoint === '/projects/proj-1/storage') return sampleProjectStorage;
      throw new Error(`Unexpected GET ${endpoint}`);
    });
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      success: true,
      project_id: 'proj-1',
      cleared_targets: ['refresh_ai_brain'],
      counts: { conversations_deleted: 1, memories_deleted: 1, pins_deleted: 1 },
    });

    await act(async () => {
      root.render(<DataStorageSettingsSection />);
    });
    await act(async () => {
      await flushAsyncRender();
    });

    expect(container.querySelector('[data-testid="storage-db-total-size"]')?.textContent).toBe('204 KB');
    expect(container.querySelector('[data-testid="context-health-banner"]')?.textContent).toContain(
      '1 orphaned workspace pin(s)',
    );

    // Click Refresh AI Brain -> requires confirmation first
    const refreshBtn = container.querySelector(
      '[data-testid="refresh-ai-brain-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      refreshBtn.click();
    });
    expect(postSpy).not.toHaveBeenCalled();

    const confirmBtn = container.querySelector(
      '[data-testid="confirm-refresh-ai-brain-btn"]',
    ) as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();
    await act(async () => {
      confirmBtn.click();
    });
    await act(async () => {
      await flushAsyncRender();
    });

    expect(postSpy).toHaveBeenCalledWith(
      '/projects/proj-1/storage/clear',
      expect.objectContaining({ targets: ['refresh_ai_brain'] }),
    );
    // Live Zustand stores for active project were synchronized immediately
    expect(useChatStore.getState().conversations).toEqual([]);
    expect(useContextStore.getState().attachedFiles).toEqual([]);
  });

  it('deletes individual conversation and switches inspector tabs', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
      if (endpoint === '/storage/overview') return sampleOverview;
      if (endpoint === '/projects/proj-1/storage') return sampleProjectStorage;
      return { conversations: [] };
    });
    const delSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ success: true });

    await act(async () => {
      root.render(<DataStorageSettingsSection />);
    });
    await act(async () => {
      await flushAsyncRender();
    });

    const delConvBtn = container.querySelector(
      '[data-testid="delete-conv-conv-1"]',
    ) as HTMLButtonElement;
    expect(delConvBtn).not.toBeNull();
    await act(async () => {
      delConvBtn.click();
    });
    await act(async () => {
      await flushAsyncRender();
    });
    expect(delSpy).toHaveBeenCalledWith('/conversations/conv-1?project_id=proj-1');

    // Switch to Memories inspector tab
    const memTab = container.querySelector(
      '[data-testid="inspector-tab-memories"]',
    ) as HTMLButtonElement;
    await act(async () => {
      memTab.click();
    });
    expect(container.querySelector('[data-testid="inspector-panel-memories"]')?.textContent).toContain(
      'Elena carries a silver compass.',
    );
  });
});
