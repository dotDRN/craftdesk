import type { LexicalEditor } from 'lexical';
import type { PermissionDomain } from '../../stores/useAIPermissionsStore';
import { useAIPermissionsStore } from '../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useProposalStore } from '../../stores/useProposalStore';
import type {
  AIEditorExecutionResult,
  AIEditorOperation,
  IndexedBlock,
} from '../editor/aiEditorOperationTypes';
import { EXECUTE_AI_EDITOR_COMMANDS } from '../../components/editor/plugins/aiEditorCommands';
import { lexicalToCanonical } from '../../features/editor/CanonicalLexicalConverter';
import { extractCanonicalPlainText } from '../../features/formats/CanonicalDocument';
import { applyOperationsToCanonical } from '../editor/canonicalPatchApplier';
import { captureEditorSnapshot } from '../../types/selection';
import { assertSafeRelativePath } from './PathGuard';

export interface IncomingToolCall {
  call_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  category?: string;
  permission_domain?: PermissionDomain | string | null;
  is_read_only?: boolean;
  is_destructive?: boolean;
  requires_confirmation?: boolean;
}

export interface ToolExecutionContext {
  activeEditor: LexicalEditor | null;
  activeTabPath: string | null;
  bufferVersion: number;
  blockSnapshot?: IndexedBlock[];
}

export interface ExecutedToolResult {
  call_id: string;
  tool_name: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface ToolHandler {
  name: string;
  category: 'editor_write' | 'editor_read' | 'file_read' | 'file_write' | 'file_destructive';
  permissionDomain: PermissionDomain | null;
  isReadOnly?: boolean;
  isDestructive?: boolean;
  describe: (args: Record<string, unknown>) => {
    label: string;
    title: string;
    summary: string;
    targetPath?: string;
  };
  execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
}

const EDITOR_WRITE_TOOL_NAMES = new Set([
  'replace_selection',
  'replace_block',
  'replace_block_range',
  'insert_blocks',
  'delete_blocks',
  'find_and_replace',
  'format_blocks',
  'format_inline',
  'reorder_blocks',
  'insert_table',
  'update_table',
  'manage_bookmark',
  'insert_link',
  'insert_special_block',
  'toggle_checklist_item',
  'replace_document',
  'clear_document',
]);

export function mapToolCallToEditorOperation(
  toolName: string,
  args: Record<string, unknown>,
): AIEditorOperation | null {
  switch (toolName) {
    case 'replace_selection':
      return {
        type: 'replace_selection',
        block_id: String(args.block_id || ''),
        selected_text: String(args.selected_text || ''),
        replacement_text: String(args.replacement_text ?? ''),
      };
    case 'replace_block':
      return {
        type: 'replace_block',
        block_id: String(args.block_id || ''),
        content_markdown: String(args.content_markdown || ''),
      };
    case 'replace_block_range':
      return {
        type: 'replace_block_range',
        start_block_id: String(args.start_block_id || ''),
        end_block_id: String(args.end_block_id || ''),
        content_markdown: String(args.content_markdown || ''),
      };
    case 'insert_blocks':
      return {
        type: 'insert_blocks',
        anchor_block_id: args.anchor_block_id ? String(args.anchor_block_id) : 'end',
        position: args.position === 'before' ? 'before' : 'after',
        content_markdown: String(args.content_markdown || ''),
      };
    case 'delete_blocks':
      return {
        type: 'delete_blocks',
        block_ids: Array.isArray(args.block_ids) ? args.block_ids.map(String) : [],
      };
    case 'find_and_replace':
      return {
        type: 'find_and_replace',
        find: String(args.find || ''),
        replace: String(args.replace ?? ''),
        block_id: args.block_id ? String(args.block_id) : undefined,
        match_case: Boolean(args.match_case),
        replace_all: args.replace_all !== false,
      };
    case 'format_blocks':
      return {
        type: 'format_blocks',
        block_ids: Array.isArray(args.block_ids) ? args.block_ids.map(String) : [],
        block_type: (args.block_type as any) || undefined,
        alignment: (args.alignment as any) || undefined,
        font_family: (args.font_family as any) || undefined,
        font_size: (args.font_size as any) || undefined,
        callout_type: (args.callout_type as any) || undefined,
        indent: typeof args.indent === 'number' ? args.indent : undefined,
        line_height: typeof args.line_height === 'number' ? args.line_height : undefined,
        clear_formatting: typeof args.clear_formatting === 'boolean' ? args.clear_formatting : undefined,
      };
    case 'format_inline':
      return {
        type: 'format_inline',
        block_id: String(args.block_id || ''),
        target_text: String(args.target_text || ''),
        marks: Array.isArray(args.marks) ? (args.marks as any) : [],
        action: (args.action as any) || 'add',
        text_color: typeof args.text_color === 'string' ? args.text_color : undefined,
        highlight_color: typeof args.highlight_color === 'string' ? args.highlight_color : undefined,
      };
    case 'reorder_blocks':
      return {
        type: 'reorder_blocks',
        block_ids: Array.isArray(args.block_ids) ? args.block_ids.map(String) : [],
        target_anchor_id: String(args.target_anchor_id || ''),
        position: args.position === 'before' ? 'before' : 'after',
      };
    case 'insert_table':
      return {
        type: 'insert_table',
        anchor_block_id: args.anchor_block_id ? String(args.anchor_block_id) : 'end',
        position: args.position === 'before' ? 'before' : 'after',
        headers: Array.isArray(args.headers) ? args.headers.map(String) : [],
        rows: Array.isArray(args.rows)
          ? args.rows.map((r) => (Array.isArray(r) ? r.map(String) : []))
          : [],
        alignments: Array.isArray(args.alignments) ? (args.alignments as any) : undefined,
      };
    case 'update_table':
      return {
        type: 'update_table',
        block_id: String(args.block_id || ''),
        action: (args.action as any) || 'set_cell',
        row_index: typeof args.row_index === 'number' ? args.row_index : undefined,
        col_index: typeof args.col_index === 'number' ? args.col_index : undefined,
        cell_value: typeof args.cell_value === 'string' ? args.cell_value : undefined,
        row_values: Array.isArray(args.row_values) ? args.row_values.map(String) : undefined,
        col_header: typeof args.col_header === 'string' ? args.col_header : undefined,
        col_values: Array.isArray(args.col_values) ? args.col_values.map(String) : undefined,
        alignment: (args.alignment as any) || undefined,
      };
    case 'manage_bookmark':
      return {
        type: 'manage_bookmark',
        action: (args.action as any) || 'add',
        block_id: args.block_id ? String(args.block_id) : undefined,
        bookmark_id: String(args.bookmark_id || ''),
        label: typeof args.label === 'string' ? args.label : undefined,
        new_bookmark_id: typeof args.new_bookmark_id === 'string' ? args.new_bookmark_id : undefined,
      };
    case 'insert_link':
      return {
        type: 'insert_link',
        block_id: String(args.block_id || ''),
        target_text: String(args.target_text || ''),
        url: String(args.url || ''),
        title: typeof args.title === 'string' ? args.title : undefined,
      };
    case 'insert_special_block':
      return {
        type: 'insert_special_block',
        anchor_block_id: args.anchor_block_id ? String(args.anchor_block_id) : 'end',
        position: args.position === 'before' ? 'before' : 'after',
        kind: (args.kind as any) || 'horizontal_rule',
        callout_type: (args.callout_type as any) || undefined,
        content_markdown: typeof args.content_markdown === 'string' ? args.content_markdown : undefined,
        footnote_id: typeof args.footnote_id === 'string' ? args.footnote_id : undefined,
        block_id: typeof args.block_id === 'string' ? args.block_id : undefined,
      };
    case 'toggle_checklist_item':
      return {
        type: 'toggle_checklist_item',
        block_id: String(args.block_id || ''),
        item_index: typeof args.item_index === 'number' ? args.item_index : 0,
        checked: Boolean(args.checked),
      };
    case 'replace_document':
      return {
        type: 'replace_document',
        content_markdown: String(args.content_markdown || ''),
      };
    case 'clear_document':
      return {
        type: 'clear_document',
      };
    default:
      return null;
  }
}

export class ToolExecutorRegistry {
  private handlers = new Map<string, ToolHandler>();

  register(handler: ToolHandler): void {
    this.handlers.set(handler.name, handler);
  }

  get(name: string): ToolHandler | undefined {
    return this.handlers.get(name);
  }

  private async executeEditorWriteBatch(
    batch: IncomingToolCall[],
    ctx: ToolExecutionContext,
  ): Promise<ExecutedToolResult[]> {
    const agentStore = useAIAgentStore.getState();
    const permStore = useAIPermissionsStore.getState();
    const decision = permStore.evaluatePermission('inFileEdits');

    if (decision === 'deny') {
      for (const call of batch) {
        agentStore.addStep({
          id: call.call_id,
          toolName: call.tool_name,
          label: `Skipped ${call.tool_name}`,
          status: 'skipped',
          detail: 'In-file AI edits are disabled in Settings.',
          timestamp: Date.now(),
        });
      }
      return batch.map((c) => ({
        call_id: c.call_id,
        tool_name: c.tool_name,
        ok: false,
        error: 'In-file AI edits are disabled in AI Permissions settings.',
      }));
    }

    if (!ctx.activeEditor) {
      return batch.map((c) => ({
        call_id: c.call_id,
        tool_name: c.tool_name,
        ok: false,
        error: 'No active editor open to apply document edits.',
      }));
    }

    const operations: AIEditorOperation[] = [];
    for (const call of batch) {
      const op = mapToolCallToEditorOperation(call.tool_name, call.arguments);
      if (op) operations.push(op);
    }

    // If user configured Review First, generate a diff proposal in ProposalPanel instead of auto-applying
    if (decision === 'ask') {
      const beforeCanonical = lexicalToCanonical(ctx.activeEditor);
      const patched = await applyOperationsToCanonical(beforeCanonical, operations);
      const proposedPlain = extractCanonicalPlainText(patched.document);
      const originalPlain = extractCanonicalPlainText(beforeCanonical);
      const snap = captureEditorSnapshot(
        ctx.activeEditor,
        ctx.bufferVersion,
        ctx.activeTabPath || undefined,
      );
      useProposalStore.getState().mountProposal(
        {
          ...snap,
          originalText: originalPlain,
          nodeKeys: [],
        },
        proposedPlain,
      );
      for (const call of batch) {
        agentStore.addStep({
          id: call.call_id,
          toolName: call.tool_name,
          label: `Opened Proposal Review (${call.tool_name})`,
          status: 'done',
          timestamp: Date.now(),
        });
      }
      return batch.map((c) => ({
        call_id: c.call_id,
        tool_name: c.tool_name,
        ok: true,
        result: { mode: 'review_first', proposed_blocks: patched.appliedCount },
      }));
    }

    // Auto-apply atomically into Lexical and mount floating Keep | View Diff | Undo All bar
    let execResult = null as AIEditorExecutionResult | null;
    ctx.activeEditor.dispatchCommand(EXECUTE_AI_EDITOR_COMMANDS, {
      commands: operations,
      expectedBufferVersion: ctx.bufferVersion,
      blockSnapshot: ctx.blockSnapshot,
      onResult: (res) => {
        execResult = res;
      },
    });

    if (!execResult || !execResult.ok) {
      const errMsg = execResult?.error || 'Failed to apply document edits.';
      for (const call of batch) {
        agentStore.addStep({
          id: call.call_id,
          toolName: call.tool_name,
          label: `Failed ${call.tool_name}`,
          status: 'error',
          detail: errMsg,
          timestamp: Date.now(),
        });
      }
      return batch.map((c) => ({
        call_id: c.call_id,
        tool_name: c.tool_name,
        ok: false,
        error: errMsg,
      }));
    }

    if (ctx.activeTabPath) {
      useWorkspaceStore.getState().markDirty(ctx.activeTabPath, true);
    }

    const existingSession = agentStore.activeEditSession;
    const isSameDoc =
      existingSession && existingSession.documentPath === (ctx.activeTabPath || null);

    agentStore.setActiveEditSession({
      id: existingSession?.id || `edit-${Date.now()}`,
      documentPath: ctx.activeTabPath || null,
      beforeCanonical: isSameDoc
        ? existingSession.beforeCanonical
        : execResult.beforeCanonical,
      afterCanonical: execResult.afterCanonical,
      appliedCount:
        (isSameDoc ? existingSession.appliedCount : 0) + execResult.appliedCount,
      affectedBlockKeys: Array.from(
        new Set([
          ...(isSameDoc ? existingSession.affectedBlockKeys : []),
          ...execResult.affectedBlockKeys,
        ]),
      ),
      operationsSummary: execResult.summary,
      timestamp: Date.now(),
    });

    for (const call of batch) {
      agentStore.addStep({
        id: call.call_id,
        toolName: call.tool_name,
        label: this.describeGeneric(call.tool_name, call.arguments),
        status: 'done',
        timestamp: Date.now(),
      });
    }

    return batch.map((c) => ({
      call_id: c.call_id,
      tool_name: c.tool_name,
      ok: true,
      result: {
        applied_count: execResult!.appliedCount,
        summary: execResult!.summary,
      },
    }));
  }

  private describeGeneric(toolName: string, args: Record<string, unknown>): string {
    const handler = this.handlers.get(toolName);
    if (handler) {
      return handler.describe(args).label;
    }
    switch (toolName) {
      case 'replace_selection':
        return `Rewrote selection in ${String(args.block_id || 'block')}`;
      case 'format_blocks': {
        const parts = [
          args.block_type,
          args.font_family,
          args.font_size,
          args.alignment,
        ]
          .filter(Boolean)
          .map(String);
        const count = (args.block_ids as string[] | undefined)?.length || 1;
        return parts.length > 0
          ? `Formatted ${count} block(s) (${parts.join(', ')})`
          : `Formatted ${count} block(s)`;
      }
      case 'format_inline':
        return `Styled "${String(args.target_text || '')}"`;
      case 'replace_block':
        return `Edited block ${String(args.block_id || '')}`;
      case 'replace_block_range':
        return `Edited ${String(args.start_block_id || '')}–${String(args.end_block_id || '')}`;
      case 'insert_blocks':
        return 'Inserted new content';
      case 'delete_blocks':
        return `Deleted ${(args.block_ids as string[] | undefined)?.length || 1} block(s)`;
      case 'find_and_replace':
        return `Replaced "${String(args.find || '')}"`;
      case 'reorder_blocks':
        return 'Reordered sections';
      case 'insert_table':
        return 'Inserted table';
      case 'update_table':
        return `Updated table in ${String(args.block_id || 'block')}`;
      case 'manage_bookmark':
        return `Bookmark ${String(args.action || 'update')}: ${String(args.bookmark_id || '')}`;
      case 'insert_link':
        return `Linked "${String(args.target_text || '')}"`;
      case 'insert_special_block':
        return `Inserted ${String(args.kind || 'block').replace(/_/g, ' ')}`;
      case 'toggle_checklist_item':
        return `Updated checklist item`;
      case 'replace_document':
        return 'Updated full document';
      case 'clear_document':
        return 'Cleared document content';
      default:
        return toolName;
    }
  }

  async executeBatch(
    calls: IncomingToolCall[],
    ctx: ToolExecutionContext,
    signal?: AbortSignal,
  ): Promise<ExecutedToolResult[]> {
    const results: ExecutedToolResult[] = [];
    const agentStore = useAIAgentStore.getState();

    let idx = 0;
    while (idx < calls.length) {
      if (signal?.aborted) break;

      const current = calls[idx];
      if (EDITOR_WRITE_TOOL_NAMES.has(current.tool_name)) {
        const writeBatch: IncomingToolCall[] = [];
        while (idx < calls.length && EDITOR_WRITE_TOOL_NAMES.has(calls[idx].tool_name)) {
          writeBatch.push(calls[idx]);
          idx += 1;
        }
        const batchResults = await this.executeEditorWriteBatch(writeBatch, ctx);
        results.push(...batchResults);
        continue;
      }

      idx += 1;
      const handler = this.handlers.get(current.tool_name);
      if (!handler) {
        results.push({
          call_id: current.call_id,
          tool_name: current.tool_name,
          ok: false,
          error: `No executor registered for tool "${current.tool_name}".`,
        });
        continue;
      }

      // Validate workspace paths up front before prompting for user confirmation
      const effectiveArgs: Record<string, unknown> = { ...(current.arguments || {}) };
      if (
        (current.tool_name === 'delete_file' || current.tool_name === 'rename_file') &&
        (!effectiveArgs.path || !String(effectiveArgs.path).trim()) &&
        ctx.activeTabPath
      ) {
        effectiveArgs.path = ctx.activeTabPath;
      }

      try {
        if (typeof effectiveArgs.path === 'string') assertSafeRelativePath(effectiveArgs.path);
        if (typeof effectiveArgs.source_path === 'string') assertSafeRelativePath(effectiveArgs.source_path);
        if (typeof effectiveArgs.destination_path === 'string') assertSafeRelativePath(effectiveArgs.destination_path);
        if (typeof effectiveArgs.destination_folder === 'string') {
          assertSafeRelativePath(effectiveArgs.destination_folder, { allowRoot: true });
        }
        if (typeof effectiveArgs.folder_path === 'string') {
          assertSafeRelativePath(effectiveArgs.folder_path, { allowRoot: true });
        }
      } catch (pathErr: any) {
        const msg = pathErr?.message || 'Invalid workspace path.';
        agentStore.addStep({
          id: current.call_id,
          toolName: current.tool_name,
          label: `Blocked invalid path`,
          status: 'error',
          detail: msg,
          timestamp: Date.now(),
        });
        results.push({
          call_id: current.call_id,
          tool_name: current.tool_name,
          ok: false,
          error: msg,
        });
        continue;
      }

      const desc = handler.describe(effectiveArgs);
      const permDecision = useAIPermissionsStore
        .getState()
        .evaluatePermission(handler.permissionDomain);

      if (permDecision === 'deny') {
        agentStore.addStep({
          id: current.call_id,
          toolName: current.tool_name,
          label: `Blocked: ${desc.label}`,
          status: 'skipped',
          detail: 'Disabled in AI Permissions settings.',
          timestamp: Date.now(),
        });
        results.push({
          call_id: current.call_id,
          tool_name: current.tool_name,
          ok: false,
          error: `Tool "${current.tool_name}" is disabled by AI Permissions settings.`,
        });
        continue;
      }

      const needsConfirmation = !handler.isReadOnly && permDecision === 'ask';

      if (needsConfirmation) {
        agentStore.addStep({
          id: current.call_id,
          toolName: current.tool_name,
          label: desc.label,
          status: 'awaiting_confirmation',
          detail: desc.summary,
          timestamp: Date.now(),
        });

        const approved = await agentStore.requestConfirmation({
          callId: current.call_id,
          toolName: current.tool_name,
          arguments: effectiveArgs,
          title: desc.title,
          summary: desc.summary,
          targetPath: desc.targetPath,
          isDestructive: Boolean(handler.isDestructive),
        });

        if (!approved || signal?.aborted) {
          agentStore.updateStep(current.call_id, {
            status: 'skipped',
            detail: 'Cancelled by user.',
          });
          results.push({
            call_id: current.call_id,
            tool_name: current.tool_name,
            ok: false,
            error: 'User declined this operation.',
          });
          continue;
        }
      }

      agentStore.addStep({
        id: current.call_id,
        toolName: current.tool_name,
        label: desc.label,
        status: 'running',
        timestamp: Date.now(),
      });

      try {
        const res = await handler.execute(effectiveArgs, ctx);
        agentStore.updateStep(current.call_id, {
          status: 'done',
          detail: desc.summary,
        });
        results.push({
          call_id: current.call_id,
          tool_name: current.tool_name,
          ok: true,
          result: res,
        });
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        agentStore.updateStep(current.call_id, {
          status: 'error',
          detail: errMsg,
        });
        results.push({
          call_id: current.call_id,
          tool_name: current.tool_name,
          ok: false,
          error: errMsg,
        });
      }
    }

    return results;
  }
}

export const toolExecutorRegistry = new ToolExecutorRegistry();
