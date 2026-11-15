import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  streamRewrite,
  streamChat,
  readEventStream,
} from '../aiClient';
import type { StreamCallbacks } from '../aiClient';

function createMockStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('aiClient - SSE Streaming & Abort Handling', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('invokes lifecycle callbacks in sequential order for successful rewrite stream', async () => {
    const sseData = [
      'data: {"type": "start"}\n\n',
      'data: {"type": "token", "content": "Whispers "}\n\n',
      'data: {"type": "token", "content": "in the "}\n\n',
      'data: {"type": "token", "content": "dark."}\n\n',
      'data: {"type": "done"}\n\n',
    ];

    const mockResponse = new Response(createMockStream(sseData), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    const callOrder: string[] = [];
    const receivedTokens: string[] = [];

    const callbacks: StreamCallbacks = {
      onStart: vi.fn(() => callOrder.push('start')),
      onToken: vi.fn((token) => {
        callOrder.push(`token:${token}`);
        receivedTokens.push(token);
      }),
      onDone: vi.fn((fullText) => callOrder.push(`done:${fullText}`)),
      onError: vi.fn(),
      onAbort: vi.fn(),
    };

    await streamRewrite(
      { selection: 'Text to rewrite', instruction: 'Make eerie' },
      callbacks,
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/ai/rewrite',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selection: 'Text to rewrite',
          instruction: 'Make eerie',
        }),
      }),
    );

    expect(callbacks.onStart).toHaveBeenCalledTimes(1);
    expect(callbacks.onToken).toHaveBeenCalledTimes(3);
    expect(receivedTokens).toEqual(['Whispers ', 'in the ', 'dark.']);
    expect(callbacks.onDone).toHaveBeenCalledWith('Whispers in the dark.');
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(callbacks.onAbort).not.toHaveBeenCalled();

    // Verify callback sequencing: start -> tokens -> done
    expect(callOrder[0]).toBe('start');
    expect(callOrder[callOrder.length - 1]).toBe('done:Whispers in the dark.');
  });

  it('correctly reassembles SSE chunks split across packet boundaries', async () => {
    // Split the JSON payload across two chunks right in the middle of a token
    const splitChunks = [
      'data: {"type": "start"}\n\ndata: {"type": "token", "con',
      'tent": "Reassembled"}\n\ndata: {"type": "done"}\n\n',
    ];

    const mockResponse = new Response(createMockStream(splitChunks), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });

    const tokens: string[] = [];
    const callbacks: StreamCallbacks = {
      onToken: (token) => tokens.push(token),
      onDone: vi.fn(),
      onError: vi.fn(),
    };

    const fullText = await readEventStream(mockResponse, callbacks);

    expect(tokens).toEqual(['Reassembled']);
    expect(fullText).toBe('Reassembled');
    expect(callbacks.onDone).toHaveBeenCalledWith('Reassembled');
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('handles streamChat request with messages and context', async () => {
    const sseData = [
      'data: {"type": "start"}\n\n',
      'data: {"type": "token", "content": "Hello user!"}\n\n',
      'data: {"type": "done"}\n\n',
    ];

    const mockResponse = new Response(createMockStream(sseData), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    const onToken = vi.fn();
    const onDone = vi.fn();

    await streamChat(
      {
        messages: [{ role: 'user', content: 'Hi' }],
        context: 'Some scene notes',
        temperature: 0.8,
      },
      { onToken, onDone },
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/ai/chat',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Hi' }],
          context: 'Some scene notes',
          temperature: 0.8,
        }),
      }),
    );

    expect(onToken).toHaveBeenCalledWith('Hello user!');
    expect(onDone).toHaveBeenCalledWith('Hello user!');
  });

  it('propagates HTTP error response to onError without throwing uncaught rejection', async () => {
    const errorBody = JSON.stringify({
      detail: 'No active AI provider configured.',
    });
    const mockResponse = new Response(errorBody, {
      status: 400,
      statusText: 'Bad Request',
      headers: { 'Content-Type': 'application/json' },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    const onError = vi.fn();
    const onDone = vi.fn();

    await streamRewrite(
      { selection: 'Sample text' },
      { onError, onDone },
    );

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toContain(
      'No active AI provider configured.',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('handles in-stream error events emitted by backend provider', async () => {
    const sseData = [
      'data: {"type": "start"}\n\n',
      'data: {"type": "token", "content": "Beginning phrase "}\n\n',
      'data: {"type": "error", "message": "Ollama connection timeout"}\n\n',
    ];

    const mockResponse = new Response(createMockStream(sseData), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    const onToken = vi.fn();
    const onDone = vi.fn();
    const onError = vi.fn();

    await streamRewrite(
      { selection: 'Draft paragraph' },
      { onToken, onDone, onError },
    );

    expect(onToken).toHaveBeenCalledWith('Beginning phrase ');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe('Ollama connection timeout');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('triggers onAbort and cleanly halts stream consumption when AbortController aborts', async () => {
    const controller = new AbortController();

    const abortError = new Error('The operation was aborted.');
    abortError.name = 'AbortError';

    globalThis.fetch = vi.fn().mockRejectedValue(abortError);

    const onAbort = vi.fn();
    const onError = vi.fn();
    const onDone = vi.fn();

    await streamRewrite(
      { selection: 'Aborted text' },
      { onAbort, onError, onDone },
      controller.signal,
    );

    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('immediately aborts and skips fetch if signal is already aborted prior to call', async () => {
    const controller = new AbortController();
    controller.abort();

    globalThis.fetch = vi.fn();

    const onAbort = vi.fn();
    const onError = vi.fn();

    await streamRewrite(
      { selection: 'Pre-aborted' },
      { onAbort, onError },
      controller.signal,
    );

    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('supports custom baseUrl parameter when specified', async () => {
    const mockResponse = new Response(
      createMockStream(['data: {"type": "done"}\n\n']),
      { status: 200 },
    );

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    await streamRewrite(
      { selection: 'Test' },
      {},
      undefined,
      'http://localhost:8000',
    );

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://localhost:8000/api/ai/rewrite',
      expect.anything(),
    );
  });

  it('falls back to backend origin when relative /api/ai route returns non-JSON 404', async () => {
    const html404Response = new Response('Not Found', {
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'text/plain' },
    });
    const okStreamResponse = new Response(
      createMockStream([
        'data: {"type": "start"}\n\n',
        'data: {"type": "token", "content": "Fallback succeeded"}\n\n',
        'data: {"type": "done"}\n\n',
      ]),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    );

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(html404Response)
      .mockResolvedValueOnce(okStreamResponse);

    const onDone = vi.fn();
    const onError = vi.fn();

    await streamChat(
      { messages: [{ role: 'user', content: 'Test fallback' }] },
      { onDone, onError },
    );

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(globalThis.fetch).toHaveBeenNthCalledWith(
      1,
      '/api/ai/chat',
      expect.anything(),
    );
    expect(globalThis.fetch).toHaveBeenNthCalledWith(
      2,
      'http://localhost:8000/api/ai/chat',
      expect.anything(),
    );
    expect(onDone).toHaveBeenCalledWith('Fallback succeeded');
    expect(onError).not.toHaveBeenCalled();
  });

  it('cancels active reader mid-stream when AbortSignal aborts after response headers arrive', async () => {
    const controller = new AbortController();
    const sseChunks = [
      'data: {"type": "start"}\n\n',
      'data: {"type": "token", "content": "First token "}\n\n',
      'data: {"type": "token", "content": "Should not appear"}\n\n',
      'data: {"type": "done"}\n\n',
    ];

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(createMockStream(sseChunks), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    const onToken = vi.fn(() => {
      // Abort mid-stream as soon as the first token arrives
      controller.abort();
    });
    const onDone = vi.fn();
    const onAbort = vi.fn();
    const onError = vi.fn();

    await streamRewrite(
      { selection: 'Mid-stream abort' },
      { onToken, onDone, onAbort, onError },
      controller.signal,
    );

    expect(onToken).toHaveBeenCalledTimes(1);
    expect(onToken).toHaveBeenCalledWith('First token ');
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
