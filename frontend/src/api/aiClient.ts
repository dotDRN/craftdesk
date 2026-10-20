export interface ContextSourceCitation {
  source_type: 'chunk' | 'memory' | 'explicit';
  label: string;
  relative_path?: string | null;
  heading_breadcrumb?: string | null;
  score?: number;
  token_count?: number;
  preview?: string;
}

export interface ContextManifestPayload {
  sources: ContextSourceCitation[];
  retrieval_mode: string;
  total_tokens: number;
}

export interface StreamCallbacks {
  onStart?: () => void;
  onContextManifest?: (manifest: ContextManifestPayload) => void;
  onToken?: (token: string) => void;
  onDone?: (fullText: string) => void;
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
  active_doc_path?: string;
  active_selection_start?: number;
  active_selection_end?: number;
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
  active_doc_path?: string;
  active_selection_start?: number;
  active_selection_end?: number;
}

export type SSEEvent =
  | { type: 'start' }
  | {
      type: 'context_manifest';
      sources: ContextSourceCitation[];
      retrieval_mode: string;
      total_tokens: number;
    }
  | { type: 'token'; content: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

/**
 * Reads a Server-Sent Events (SSE) stream from a fetch Response, invoking lifecycle callbacks.
 * Handles boundary splitting, JSON event decoding, and error propagation.
 */
export async function readEventStream(
  response: Response,
  callbacks: StreamCallbacks,
): Promise<string> {
  if (!response.ok) {
    let errorMsg = `HTTP ${response.status}: ${response.statusText}`;
    try {
      const errorBody = await response.text();
      try {
        const errorJson = JSON.parse(errorBody);
        errorMsg = errorJson.detail || errorJson.message || errorBody;
      } catch {
        if (errorBody) errorMsg = errorBody;
      }
    } catch {
      // Ignore text decoding failure on error response
    }
    const err = new Error(errorMsg) as Error & { _emitted?: boolean };
    err._emitted = true;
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

  let buffer = '';
  let accumulatedText = '';
  let errorEmitted = false;
  let doneEmitted = false;

  const processRawEvent = (rawBlock: string): boolean => {
    const lines = rawBlock.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;

      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) continue;

      try {
        const data: SSEEvent = JSON.parse(jsonStr);
        if (data.type === 'start') {
          callbacks.onStart?.();
        } else if (data.type === 'context_manifest') {
          callbacks.onContextManifest?.({
            sources: data.sources || [],
            retrieval_mode: data.retrieval_mode || 'fts5',
            total_tokens: data.total_tokens || 0,
          });
        } else if (data.type === 'token') {
          accumulatedText += data.content;
          callbacks.onToken?.(data.content);
        } else if (data.type === 'done') {
          doneEmitted = true;
          callbacks.onDone?.(accumulatedText);
        } else if (data.type === 'error') {
          errorEmitted = true;
          const err = new Error(data.message || 'AI streaming error');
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
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      while (buffer.includes('\n\n')) {
        const boundary = buffer.indexOf('\n\n');
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const stop = processRawEvent(rawEvent);
        if (stop) {
          return accumulatedText;
        }
      }
    }

    // Flush any remaining buffered content
    buffer += decoder.decode();
    if (buffer.trim()) {
      processRawEvent(buffer);
    }

    if (!doneEmitted && !errorEmitted) {
      doneEmitted = true;
      callbacks.onDone?.(accumulatedText);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be closed or released
    }
  }

  return accumulatedText;
}

const DEFAULT_BACKEND_ORIGIN =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string> }).env?.VITE_API_ORIGIN) ||
  'http://localhost:8000';

function shouldFallbackToBackendOrigin(
  baseUrl: string | undefined,
  response: Response,
): boolean {
  if (baseUrl || response.status !== 404) return false;
  const contentType = response.headers?.get('content-type') || '';
  return !contentType.includes('application/json');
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

  const endpoint = baseUrl
    ? `${baseUrl.replace(/\/+$/, '')}/api/ai/rewrite`
    : '/api/ai/rewrite';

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
      const fallbackEndpoint = `${DEFAULT_BACKEND_ORIGIN.replace(/\/+$/, '')}/api/ai/rewrite`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks);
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

  const endpoint = baseUrl
    ? `${baseUrl.replace(/\/+$/, '')}/api/ai/chat`
    : '/api/ai/chat';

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
      const fallbackEndpoint = `${DEFAULT_BACKEND_ORIGIN.replace(/\/+$/, '')}/api/ai/chat`;
      response = await fetch(fallbackEndpoint, requestInit);
    }

    await readEventStream(response, callbacks);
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
  readEventStream,
};
