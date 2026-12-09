import { describe, it, expect } from 'vitest';
import {
  computeChatContextUsage,
  DEFAULT_CHAT_CONTEXT_WINDOW,
} from '../chatContextUsage';

describe('computeChatContextUsage', () => {
  it('computes healthy baseline usage and 100% readability when no large files are attached', () => {
    const metrics = computeChatContextUsage({
      attachedFiles: [],
      openTabs: [],
      activeTabPath: null,
      messages: [{ role: 'user', content: 'Hello!' }],
      draftInput: '',
    });

    expect(metrics.contextWindow).toBe(DEFAULT_CHAT_CONTEXT_WINDOW);
    expect(metrics.usagePercent).toBeLessThan(10);
    expect(metrics.readablePercent).toBe(100);
    expect(metrics.truncated).toBe(false);
    expect(metrics.status).toBe('healthy');
  });

  it('reduces readablePercent and marks truncated when attached files exceed usable budget', () => {
    const hugeContent = 'A'.repeat(60000); // ~15,000 tokens
    const metrics = computeChatContextUsage({
      attachedFiles: [
        {
          path: 'external://Huge.docx',
          name: 'Huge.docx',
          content: hugeContent,
          charCount: hugeContent.length,
          estimatedTokens: 15000,
        },
      ],
      openTabs: [],
      activeTabPath: null,
      messages: [],
      draftInput: '',
    });

    expect(metrics.usagePercent).toBe(100);
    expect(metrics.readablePercent).toBeLessThan(100);
    expect(metrics.truncated).toBe(true);
    expect(metrics.status).toBe('critical');
    expect(metrics.fileCoverage[0].truncated).toBe(true);
  });

  it('deduplicates open tab tokens when the tab is already pinned in attachedFiles', () => {
    const docText = 'W'.repeat(4000); // 1000 tokens
    const metrics = computeChatContextUsage({
      attachedFiles: [
        {
          path: 'Chapter1.md',
          name: 'Chapter1.md',
          content: docText,
          charCount: docText.length,
          estimatedTokens: 1000,
        },
      ],
      openTabs: [
        {
          path: 'Chapter1.md',
          name: 'Chapter1.md',
          isDirty: false,
          cleanSnapshot: docText,
        },
      ],
      activeTabPath: 'Chapter1.md',
      messages: [],
      draftInput: '',
    });

    expect(metrics.breakdown.attachedTokens).toBe(1000);
    expect(metrics.breakdown.workspaceTokens).toBe(0);
  });

  it('uses server-verified metrics when serverUsage is provided', () => {
    const metrics = computeChatContextUsage({
      attachedFiles: [],
      openTabs: [],
      activeTabPath: null,
      messages: [],
      draftInput: '',
      serverUsage: {
        prompt_tokens: 8500,
        context_tokens: 8000,
        history_tokens: 500,
        context_window: 12288,
        usage_percent: 69.2,
        coverage_percent: 78.5,
        truncated: true,
        file_coverage: [
          {
            name: 'Brief.docx',
            included_chars: 15700,
            total_chars: 20000,
            coverage_percent: 78.5,
            truncated: true,
          },
        ],
      },
    });

    expect(metrics.isServerVerified).toBe(true);
    expect(metrics.usedTokens).toBe(8500);
    expect(metrics.usagePercent).toBe(69);
    expect(metrics.readablePercent).toBe(79);
    expect(metrics.truncated).toBe(true);
    expect(metrics.status).toBe('warning');
  });

  it('uses providerContextWindow when serverUsage is absent', () => {
    const metrics = computeChatContextUsage({
      attachedFiles: [],
      openTabs: [],
      activeTabPath: null,
      messages: [{ role: 'user', content: 'Hello world' }],
      draftInput: '',
      providerContextWindow: 65536,
    });

    expect(metrics.isServerVerified).toBe(false);
    expect(metrics.contextWindow).toBe(65536);
    expect(metrics.usableInputTokens).toBe(65536 - 2048);
  });
});
