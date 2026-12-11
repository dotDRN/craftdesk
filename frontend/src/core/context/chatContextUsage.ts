import { estimateTokenCount, type AttachedContextFile } from '../../stores/useContextStore';
import type { WorkspaceFile } from '../../stores/useWorkspaceStore';
import {
  extractCanonicalProseText,
  sanitizeSnapshotToPlainText,
} from '../../features/formats/CanonicalDocument';
import type { ChatMessage } from '../../stores/useChatStore';

export const DEFAULT_CHAT_CONTEXT_WINDOW = 12288;
export const RESPONSE_RESERVE_TOKENS = 2048;
export const SYSTEM_OVERHEAD_TOKENS = 250;

export interface FileCoverageItem {
  name: string;
  included_chars: number;
  total_chars: number;
  coverage_percent: number;
  truncated: boolean;
}

export interface ServerContextUsage {
  prompt_tokens: number;
  context_tokens: number;
  history_tokens: number;
  context_window: number;
  usage_percent: number;
  coverage_percent: number;
  truncated: boolean;
  file_coverage?: FileCoverageItem[];
}

export interface ChatContextMetrics {
  usedTokens: number;
  contextWindow: number;
  usableInputTokens: number;
  usagePercent: number;
  readablePercent: number;
  truncated: boolean;
  status: 'healthy' | 'warning' | 'critical';
  breakdown: {
    systemTokens: number;
    attachedTokens: number;
    workspaceTokens: number;
    historyTokens: number;
  };
  fileCoverage: FileCoverageItem[];
  isServerVerified: boolean;
}

export function computeChatContextUsage(params: {
  attachedFiles: AttachedContextFile[];
  openTabs: WorkspaceFile[];
  activeTabPath: string | null;
  messages: Pick<ChatMessage, 'role' | 'content'>[];
  draftInput: string;
  serverUsage?: ServerContextUsage | null;
  providerContextWindow?: number | null;
}): ChatContextMetrics {
  const {
    attachedFiles,
    openTabs,
    activeTabPath,
    messages,
    draftInput,
    serverUsage,
    providerContextWindow,
  } = params;

  const attachedPaths = new Set(attachedFiles.map((f) => f.path));

  const attachedTokens = attachedFiles.reduce((sum, f) => sum + f.estimatedTokens, 0);

  let workspaceTokens = 0;
  for (const tab of openTabs) {
    if (attachedPaths.has(tab.path)) continue;
    let tabText = '';
    if (tab.canonicalContent) {
      tabText = extractCanonicalProseText(tab.canonicalContent);
    } else if (tab.cleanSnapshot) {
      tabText = sanitizeSnapshotToPlainText(tab.cleanSnapshot);
    }
    const trimmed = tabText.trim();
    if (!trimmed) continue;
    const cap = tab.path === activeTabPath ? 32000 : 4000;
    workspaceTokens += estimateTokenCount(trimmed.slice(0, cap));
  }

  let historyTokens = 0;
  for (const msg of messages) {
    historyTokens += estimateTokenCount(msg.content) + 6;
  }
  if (draftInput.trim()) {
    historyTokens += estimateTokenCount(draftInput) + 6;
  }

  const systemTokens = SYSTEM_OVERHEAD_TOKENS;
  const contextWindow =
    serverUsage?.context_window ||
    (providerContextWindow && providerContextWindow > 0 ? providerContextWindow : 0) ||
    DEFAULT_CHAT_CONTEXT_WINDOW;
  const usableInputTokens = Math.max(1024, contextWindow - RESPONSE_RESERVE_TOKENS);

  const estimatedUsedTokens = systemTokens + attachedTokens + workspaceTokens + historyTokens;
  const isServerVerified = Boolean(serverUsage && serverUsage.prompt_tokens > 0);
  const usedTokens = isServerVerified ? serverUsage!.prompt_tokens : estimatedUsedTokens;

  const usagePercent = Math.min(100, Math.round((usedTokens / contextWindow) * 100));

  const historyContribution = Math.min(historyTokens, Math.floor(usableInputTokens * 0.35));
  const attachedBudget = Math.floor(
    Math.max(1024, usableInputTokens - systemTokens - historyContribution) * 0.75,
  );

  let readablePercent: number;
  if (isServerVerified && typeof serverUsage?.coverage_percent === 'number') {
    readablePercent = Math.max(0, Math.min(100, Math.round(serverUsage.coverage_percent)));
  } else if (attachedTokens > 0) {
    readablePercent = Math.min(100, Math.round((attachedBudget / attachedTokens) * 100));
  } else if (usedTokens > usableInputTokens) {
    readablePercent = Math.max(10, Math.round((usableInputTokens / usedTokens) * 100));
  } else {
    readablePercent = 100;
  }

  const fileCoverage: FileCoverageItem[] =
    isServerVerified && Array.isArray(serverUsage?.file_coverage)
      ? serverUsage!.file_coverage
      : attachedFiles.map((f) => {
          const fileShare =
            attachedTokens > 0
              ? Math.max(256, Math.floor((f.estimatedTokens / attachedTokens) * attachedBudget))
              : attachedBudget;
          const cov =
            f.estimatedTokens <= fileShare
              ? 100
              : Math.min(100, Math.round((fileShare / f.estimatedTokens) * 100));
          return {
            name: f.name,
            included_chars: Math.min(f.charCount, fileShare * 4),
            total_chars: f.charCount,
            coverage_percent: cov,
            truncated: cov < 100,
          };
        });

  const truncated =
    Boolean(serverUsage?.truncated) || readablePercent < 100 || usedTokens > usableInputTokens;

  let status: 'healthy' | 'warning' | 'critical' = 'healthy';
  if (usagePercent >= 90 || readablePercent < 70) {
    status = 'critical';
  } else if (usagePercent >= 65 || truncated) {
    status = 'warning';
  }

  return {
    usedTokens,
    contextWindow,
    usableInputTokens,
    usagePercent,
    readablePercent,
    truncated,
    status,
    breakdown: {
      systemTokens,
      attachedTokens,
      workspaceTokens,
      historyTokens,
    },
    fileCoverage,
    isServerVerified,
  };
}
