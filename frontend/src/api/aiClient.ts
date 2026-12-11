import { getApiOrigin } from './client';

export interface ContextSourceCitation {
  source_type: 'chunk' | 'memory' | 'explicit' | 'conversation' | 'web' | 'pin';
  label: string;
  relative_path?: string | null;
  heading_breadcrumb?: string | null;
  score?: number;
  token_count?: number;
  preview?: string;
}

export interface FileCoverageItem {
  name: string;
  included_chars: number;
  total_chars: number;
  coverage_percent: number;
  truncated: boolean;
}

export interface ContextUsagePayload {
  prompt_tokens: number;
  context_tokens: number;
  history_tokens: number;
  context_window: number;
  usage_percent: number;
  coverage_percent: number;
  truncated: boolean;
  file_coverage?: FileCoverageItem[];
}

export interface ContextManifestPayload {
  sources: ContextSourceCitation[];
  retrieval_mode: string;
  total_tokens: number;
  prompt_tokens?: number;
  context_window?: number;
  usage_percent?: number;
  coverage_percent?: number;
  truncated?: boolean;
  file_coverage?: FileCoverageItem[];
}

export interface WebSourceItem {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

export interface ProposalEventPayload {
  operation_type: 'replace_selection' | 'insert_at_cursor';
  original_text: string;
  proposed_text: string;
  rationale?: string;
  document_path?: string | null;
}

export interface IntentEventPayload {
  capability: string;
  emits_proposal: boolean;
  proposal_operation?: string | null;
  needs_web_search?: boolean;
  tools_used?: string[];
}

export interface SavedMemoryPayload {
  id: string;
  project_id: string;
  category: string;
  subject: string;
  content: string;
  authority: string;
  status: string;
  supersedes_id?: string | null;
}

export interface ToolCallEventPayload {
  call_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  category?: string;
  permission_domain?: string | null;
  is_read_only?: boolean;
  is_destructive?: boolean;
  requires_confirmation?: boolean;
}

export interface AwaitingToolResultsPayload {
  run_id: string;
  step: number;
  max_steps: number;
  pending_call_ids: string[];
}

export interface AgentStepEventPayload {
  tool_name?: string;
  status?: string;
  message?: string;
}

export interface StatusEventPayload {
  phase: string;
  message: string;
}

export interface ModelSwitchedEventPayload {
  from_provider_id?: string | null;
  from_model?: string | null;
  to_provider_id?: string | null;
  to_provider_name?: string | null;
  to_model: string;
  reason: string;
  reset_at?: number | null;
}

export interface QuotaUpdateEventPayload {
  provider_id: string;
  model: string;
  status: string;
  remaining_percent?: number | null;
  reset_at?: number | null;
  reason?: string | null;
  usage_today?: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    cost_usd: number;
  };
}

export interface StreamCallbacks {
  onStart?: () => void;
  onStatus?: (status: StatusEventPayload) => void;
  onModelSwitched?: (switched: ModelSwitchedEventPayload) => void;
  onQuotaUpdate?: (quota: QuotaUpdateEventPayload) => void;
  onIntent?: (intent: IntentEventPayload) => void;
  onContextManifest?: (manifest: ContextManifestPayload) => void;
  onContextUsage?: (usage: ContextUsagePayload) => void;
  onWebSources?: (sources: WebSourceItem[]) => void;
  onMemorySaved?: (memory: SavedMemoryPayload) => void;
  onProposal?: (proposal: ProposalEventPayload) => void;
  onToolCall?: (toolCall: ToolCallEventPayload) => void;
  onAwaitingToolResults?: (payload: AwaitingToolResultsPayload) => void;
  onAgentStep?: (step: AgentStepEventPayload) => void;
  onToken?: (token: string) => void;
  onDone?: (
    fullText: string,
    meta?: {
      conversation_id?: string;
      message_id?: string;
      awaiting_continuation?: boolean;
      run_id?: string;
      provider_id?: string | null;
      model?: string | null;
    },
  ) => void;
  onError?: (error: Error) => void;
  onAbort?: () => void;
}

export interface RewriteRequestPayload {
  selection: string;
  operation?: string;
  instruction?: string;
  context?: string;
  temperature?: number;
  project_id?: string;
  conversation_id?: string;
  active_doc_path?: string;
  active_selection_start?: number;
  active_selection_end?: number;
  allow_web_search?: boolean;
  include_context_usage?: boolean;
  chat_mode?: 'auto' | 'brainstorm' | 'research' | 'plan' | 'ask';
  is_temporary?: boolean;
  temporary_context?: string;
  provider_id?: string | null;
  model?: string | null;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequestPayload {
  messages: ChatMessage[];
  context?: string;
  temperature?: number;
  project_id?: string;
  conversation_id?: string;
  active_doc_path?: string;
  active_document_excerpt?: string;
  active_selection_start?: number;
  active_selection_end?: number;
  allow_web_search?: boolean;
  include_context_usage?: boolean;
  chat_mode?: 'auto' | 'brainstorm' | 'research' | 'plan' | 'ask';
  is_temporary?: boolean;
  temporary_context?: string;
  provider_id?: string | null;
  model?: string | null;
}

export interface EditorScopePayload {
  document_path?: string | null;
  scope_type?: 'selection' | 'block_range' | 'insert_at_cursor' | 'full_document' | 'none';
  selected_text?: string | null;
  surrounding_before?: string | null;
  surrounding_after?: string | null;
  selection_start?: number | null;
  selection_end?: number | null;
  section_heading?: string | null;
  active_document_excerpt?: string | null;
  buffer_version?: number | null;
  document_blocks?: Array<{
    id: string;
    type: string;
    level?: number;
    list_type?: string;
    markdown: string;
  }> | null;
  document_outline?: Array<{
    block_id: string;
    type: string;
    level?: number;
    preview: string;
  }> | null;
  total_blocks?: number | null;
  cursor_block_id?: string | null;
  selected_block_ids?: string[] | null;
  is_empty_document?: boolean | null;
  document_style?: {
    word_count: number;
    paragraph_count: number;
    has_headings: boolean;
    heading_levels: number[];
    has_lists: boolean;
    has_tables?: boolean;
    has_checklists?: boolean;
    bookmark_ids?: string[];
    dominant_font_family?: string;
    dominant_font_size?: string;
  } | null;
}

export type InteractMode =
  | 'auto'
  | 'agent'
  | 'edit'
  | 'create'
  | 'ask'
  | 'brainstorm'
  | 'analyze'
  | 'retrieve'
  | 'research'
  | 'remember';

export interface InteractRequestPayload {
  prompt: string;
  project_id?: string | null;
  conversation_id?: string | null;
  mode?: InteractMode;
  operation_id?: string | null;
  editor_scope?: EditorScopePayload | null;
  explicit_context?: string | null;
  temporary_context?: string | null;
  messages?: ChatMessage[] | null;
  allow_web_search?: boolean;
  temperature?: number | null;
  workspace_tree?: Array<{ path: string; type: 'file' | 'folder' }> | null;
  permissions?: Record<string, unknown> | null;
  execution_mode?: 'autonomous' | 'review';
  persist_to_chat?: boolean;
  include_recent_chat?: boolean;
  chat_reference_messages?: ChatMessage[] | null;
  provider_id?: string | null;
  model?: string | null;
}

export interface InteractContinuePayload {
  run_id: string;
  project_id?: string | null;
  tool_results: Array<{
    call_id: string;
    tool_name: string;
    ok: boolean;
    result?: unknown;
    error?: string;
  }>;
}

export type SSEEvent =
  | { type: 'start'; task_type?: string; tools_used?: string[] }
  | ({ type: 'status' } & StatusEventPayload)
  | ({ type: 'model_switched' } & ModelSwitchedEventPayload)
  | ({ type: 'quota_update' } & QuotaUpdateEventPayload)
  | ({ type: 'intent' } & IntentEventPayload)
  | {
      type: 'context_manifest';
      sources: ContextSourceCitation[];
      retrieval_mode: string;
      total_tokens: number;
      prompt_tokens?: number;
      context_window?: number;
      usage_percent?: number;
      coverage_percent?: number;
      truncated?: boolean;
      file_coverage?: FileCoverageItem[];
    }
  | ({ type: 'context_usage' } & ContextUsagePayload)
  | { type: 'web_sources'; results: WebSourceItem[] }
  | { type: 'memory_saved'; memory: SavedMemoryPayload }
  | ({ type: 'proposal' } & ProposalEventPayload)
  | ({ type: 'tool_call' } & ToolCallEventPayload)
  | ({ type: 'awaiting_tool_results' } & AwaitingToolResultsPayload)
  | ({ type: 'agent_step' } & AgentStepEventPayload)
  | { type: 'token'; content: string }
  | {
      type: 'done';
      conversation_id?: string;
      message_id?: string;
      awaiting_continuation?: boolean;
      run_id?: string;
      provider_id?: string | null;
      model?: string | null;
    }
  | { type: 'error'; message: string; code?: string; next_reset_at?: number | null };

/**
 * Reads a Server-Sent Events (SSE) stream from a fetch Response, invoking lifecycle callbacks.
 * Handles boundary splitting, JSON event decoding, and error propagation.
 */
export async function readEventStream(
  response: Response,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  if (!response.ok) {
    let errorMsg = `HTTP ${response.status}: ${response.statusText}`;
    let errorCode: string | undefined;
    let nextResetAt: number | null | undefined;
    try {
      const errorBody = await response.text();
      try {
        const errorJson = JSON.parse(errorBody);
        if (errorJson.detail && typeof errorJson.detail === 'object') {
          errorMsg = errorJson.detail.message || errorMsg;
          errorCode = errorJson.detail.code;
          nextResetAt = errorJson.detail.next_reset_at;
        } else {
          errorMsg = errorJson.detail || errorJson.message || errorBody;
        }
      } catch {
        if (errorBody) errorMsg = errorBody;
      }
    } catch {
      // Ignore text decoding failure on error response
    }
    const err = new Error(errorMsg) as Error & {
      _emitted?: boolean;
      code?: string;
      next_reset_at?: number | null;
    };
    err._emitted = true;
    if (errorCode) err.code = errorCode;
    if (nextResetAt !== undefined) err.next_reset_at = nextResetAt;
    callbacks.onError?.(err);
    throw err;
  }

  if (!response.body) {
    const err = new Error('Response body is null or not readable') as Error & {
      _emitted?: boolean;
    };
    err._emitted = true;
    callbacks.onError?.(err);
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');

  const onSignalAbort = () => {
    reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onSignalAbort, { once: true });

  let buffer = '';
  let accumulatedText = '';
  let errorEmitted = false;
  let doneEmitted = false;

  const processRawEvent = (rawBlock: string): boolean => {
    if (signal?.aborted) return true;
    const lines = rawBlock.split(/\r?\n/);
    for (const line of lines) {
      if (signal?.aborted) return true;
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;

      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;

      try {
        const data: SSEEvent = JSON.parse(jsonStr);
        if (data.type === 'start') {
          callbacks.onStart?.();
        } else if (data.type === 'status') {
          callbacks.onStatus?.({
            phase: data.phase || 'working',
            message: data.message || '',
          });
        } else if (data.type === 'model_switched') {
          callbacks.onModelSwitched?.({
            from_provider_id: data.from_provider_id,
            from_model: data.from_model,
            to_provider_id: data.to_provider_id,
            to_provider_name: data.to_provider_name,
            to_model: data.to_model,
            reason: data.reason,
            reset_at: data.reset_at,
          });
        } else if (data.type === 'quota_update') {
          callbacks.onQuotaUpdate?.({
            provider_id: data.provider_id,
            model: data.model,
            status: data.status,
            remaining_percent: data.remaining_percent,
            reset_at: data.reset_at,
            reason: data.reason,
            usage_today: data.usage_today,
          });
        } else if (data.type === 'intent') {
          callbacks.onIntent?.({
            capability: data.capability,
            emits_proposal: data.emits_proposal,
            proposal_operation: data.proposal_operation,
            needs_web_search: data.needs_web_search,
            tools_used: data.tools_used,
          });
        } else if (data.type === 'context_manifest') {
          callbacks.onContextManifest?.({
            sources: data.sources || [],
            retrieval_mode: data.retrieval_mode || 'fts5',
            total_tokens: data.total_tokens || 0,
            prompt_tokens: data.prompt_tokens,
            context_window: data.context_window,
            usage_percent: data.usage_percent,
            coverage_percent: data.coverage_percent,
            truncated: data.truncated,
            file_coverage: data.file_coverage,
          });
        } else if (data.type === 'context_usage') {
          callbacks.onContextUsage?.({
            prompt_tokens: data.prompt_tokens || 0,
            context_tokens: data.context_tokens || 0,
            history_tokens: data.history_tokens || 0,
            context_window: data.context_window || 12288,
            usage_percent: data.usage_percent || 0,
            coverage_percent: data.coverage_percent ?? 100,
            truncated: Boolean(data.truncated),
            file_coverage: data.file_coverage,
          });
        } else if (data.type === 'web_sources') {
          callbacks.onWebSources?.(data.results || []);
        } else if (data.type === 'memory_saved') {
          callbacks.onMemorySaved?.(data.memory);
        } else if (data.type === 'proposal') {
          callbacks.onProposal?.({
            operation_type: data.operation_type || 'replace_selection',
            original_text: data.original_text || '',
            proposed_text: data.proposed_text || '',
            rationale: data.rationale,
            document_path: data.document_path,
          });
        } else if (data.type === 'tool_call') {
          callbacks.onToolCall?.({
            call_id: data.call_id,
            tool_name: data.tool_name,
            arguments: data.arguments || {},
            category: data.category,
            permission_domain: data.permission_domain,
            is_read_only: data.is_read_only,
            is_destructive: data.is_destructive,
            requires_confirmation: data.requires_confirmation,
          });
        } else if (data.type === 'awaiting_tool_results') {
          callbacks.onAwaitingToolResults?.({
            run_id: data.run_id,
            step: data.step,
            max_steps: data.max_steps,
            pending_call_ids: data.pending_call_ids || [],
          });
        } else if (data.type === 'agent_step') {
          callbacks.onAgentStep?.({
            tool_name: data.tool_name,
            status: data.status,
            message: data.message,
          });
        } else if (data.type === 'token') {
          accumulatedText += data.content;
          callbacks.onToken?.(data.content);
        } else if (data.type === 'done') {
          doneEmitted = true;
          if (
            data.conversation_id ||
            data.message_id ||
            data.awaiting_continuation ||
            data.run_id ||
            data.provider_id ||
            data.model
          ) {
            callbacks.onDone?.(accumulatedText, {
              conversation_id: data.conversation_id,
              message_id: data.message_id,
              awaiting_continuation: data.awaiting_continuation,
              run_id: data.run_id,
              provider_id: data.provider_id,
              model: data.model,
            });
          } else {
            callbacks.onDone?.(accumulatedText);
          }
        } else if (data.type === 'error') {
          errorEmitted = true;
          const err = new Error(data.message || 'AI streaming error') as Error & {
            code?: string;
            next_reset_at?: number | null;
          };
          if (data.code) err.code = data.code;
          if (data.next_reset_at !== undefined) err.next_reset_at = data.next_reset_at;
          callbacks.onError?.(err);
          return true; // Stop processing further events
        }
      } catch {
        // Ignore unparseable or non-JSON SSE heartbeat data
      }
    }
    return false;
  };

  try {
    while (true) {
      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const { done, value } = await reader.read();

      if (signal?.aborted) {
        const abortErr = new Error('The operation was aborted.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      while (buffer.includes('\n\n')) {
        if (signal?.aborted) {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        const boundary = buffer.indexOf('\n\n');
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const stop = processRawEvent(rawEvent);
        if (stop) {
          if (signal?.aborted) {
            const abortErr = new Error('The operation was aborted.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          return accumulatedText;
        }
      }
    }

    if (signal?.aborted) {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    // Flush any remaining buffered content
    buffer += decoder.decode();
    if (buffer.trim()) {
      processRawEvent(buffer);
    }

    if (!doneEmitted && !errorEmitted && !signal?.aborted) {
      doneEmitted = true;
      callbacks.onDone?.(accumulatedText);
    }
  } finally {
    signal?.removeEventListener('abort', onSignalAbort);
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be closed or released
    }
  }

  return accumulatedText;
}

function shouldFallbackToBackendOrigin(
  baseUrl: string | undefined,
  response: Response,
): boolean {
  if (baseUrl || response.status !== 404) return false;
  const contentType = response.headers?.get('content-type') || '';
  return !contentType.includes('application/json');
}

function getBackendEndpoint(path: string, baseUrl?: string): string {
  if (baseUrl) {
    return `${baseUrl.replace(/\/+$/, '')}${path}`;
  }
  return path;
}

/**
 * Initiates an AI rewrite request and streams SSE tokens with lifecycle callbacks.
 */
export async function streamRewrite(
  payload: RewriteRequestPayload,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  baseUrl?: string,
): Promise<void> {
  if (signal?.aborted) {
    callbacks.onAbort?.();
    return;
  }

  const endpoint = getBackendEndpoint('/api/ai/rewrite', baseUrl);

  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  };

  try {
    let response = await fetch(endpoint, requestInit);
    if (shouldFallbackToBackendOrigin(baseUrl, response)) {
      const fallbackEndpoint = `${getApiOrigin()}/api/ai/rewrite`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks, signal);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      callbacks.onAbort?.();
      return;
    }
    if (!(err as any)?._emitted) {
      callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

/**
 * Initiates an AI chat request and streams SSE tokens with lifecycle callbacks.
 */
export async function streamChat(
  payload: ChatRequestPayload,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  baseUrl?: string,
): Promise<void> {
  if (signal?.aborted) {
    callbacks.onAbort?.();
    return;
  }

  const endpoint = getBackendEndpoint('/api/ai/chat', baseUrl);

  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  };

  try {
    let response = await fetch(endpoint, requestInit);
    if (shouldFallbackToBackendOrigin(baseUrl, response)) {
      const fallbackEndpoint = `${getApiOrigin()}/api/ai/chat`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks, signal);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      callbacks.onAbort?.();
      return;
    }
    if (!(err as any)?._emitted) {
      callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

/**
 * Initiates a Universal AI Orchestrator interaction request (POST /api/ai/interact)
 * supporting all workspace intents, 5-tier memory, online web search, and proposals.
 */
export async function streamInteract(
  payload: InteractRequestPayload,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  baseUrl?: string,
): Promise<void> {
  if (signal?.aborted) {
    callbacks.onAbort?.();
    return;
  }

  const endpoint = getBackendEndpoint('/api/ai/interact', baseUrl);

  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  };

  try {
    let response = await fetch(endpoint, requestInit);
    if (shouldFallbackToBackendOrigin(baseUrl, response)) {
      const fallbackEndpoint = `${getApiOrigin()}/api/ai/interact`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks, signal);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      callbacks.onAbort?.();
      return;
    }
    if (!(err as any)?._emitted) {
      callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

/**
 * Continues an active multi-step agent interaction by sending client-executed tool results.
 */
export async function streamInteractContinue(
  payload: InteractContinuePayload,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  baseUrl?: string,
): Promise<void> {
  if (signal?.aborted) {
    callbacks.onAbort?.();
    return;
  }

  const endpoint = getBackendEndpoint('/api/ai/interact/continue', baseUrl);

  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  };

  try {
    let response = await fetch(endpoint, requestInit);
    if (shouldFallbackToBackendOrigin(baseUrl, response)) {
      const fallbackEndpoint = `${getApiOrigin()}/api/ai/interact/continue`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks, signal);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      callbacks.onAbort?.();
      return;
    }
    if (!(err as any)?._emitted) {
      callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

export const aiClient = {
  streamRewrite,
  streamChat,
  streamInteract,
  streamInteractContinue,
  readEventStream,
};
