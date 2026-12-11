import React from 'react';
import {
  ShieldCheck,
  Zap,
  Eye,
  AlertTriangle,
  RotateCcw,
  Check,
  SlidersHorizontal,
} from 'lucide-react';
import {
  useAIPermissionsStore,
  type AuthorityPreset,
  type FileDomainPolicy,
  type InFileEditPolicy,
  type PermissionDomain,
} from '../../stores/useAIPermissionsStore';

const PRESET_CARDS: Array<{
  id: Exclude<AuthorityPreset, 'custom'>;
  title: string;
  subtitle: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'standard',
    title: 'Standard (Recommended)',
    subtitle: 'Safe Autonomous Editing',
    description:
      'In-file edits and file creation apply immediately with Undo All. Deleting files or folders asks for confirmation.',
    icon: <ShieldCheck size={18} className="text-[var(--accent-primary)]" />,
  },
  {
    id: 'review_first',
    title: 'Review First',
    subtitle: 'Human-in-the-Loop',
    description:
      'Prompt before modifying files or creating/deleting workspace items. Best for strict manual review.',
    icon: <Eye size={18} className="text-[var(--accent-primary)]" />,
  },
  {
    id: 'turbo',
    title: 'Turbo (Full Authority)',
    subtitle: 'Unrestricted Autonomous Agent',
    description:
      'Grants AI full permission to edit, create, rename, move, and delete files or folders without confirmation popups.',
    icon: <Zap size={18} className="text-[var(--status-warning)]" />,
  },
];

const FILE_DOMAIN_ROWS: Array<{
  domain: Exclude<PermissionDomain, 'inFileEdits'>;
  label: string;
  description: string;
  destructive?: boolean;
}> = [
  {
    domain: 'fileCreateAndOpen',
    label: 'Create, Convert & Open Files / Folders',
    description:
      'Create new chapters, notes, folders, duplicate files/folders, convert formats, pin context, and open or close tabs.',
  },
  {
    domain: 'fileRenameAndMove',
    label: 'Rename & Move Files / Folders',
    description: 'Rename manuscripts or folders and reorganize them across workspace directories.',
  },
  {
    domain: 'editOtherFiles',
    label: 'Edit Other Workspace Files',
    description: 'Modify closed or background workspace documents outside the active editor tab.',
  },
  {
    domain: 'fileDelete',
    label: 'Delete Files',
    description: 'Permanently remove files from the active workspace.',
    destructive: true,
  },
  {
    domain: 'folderDelete',
    label: 'Delete Folders',
    description: 'Recursively remove directories and their contents from the active workspace.',
    destructive: true,
  },
];

export const AIPermissionsSettings: React.FC = () => {
  const {
    preset,
    turboMode,
    inFileEdits,
    fileCreateAndOpen,
    fileRenameAndMove,
    editOtherFiles,
    fileDelete,
    folderDelete,
    maxAgentSteps,
    showEditHighlights,
    applyPreset,
    setTurboMode,
    setDomainPermission,
    setMaxAgentSteps,
    setShowEditHighlights,
    resetDefaults,
  } = useAIPermissionsStore();

  const fileDomainValues: Record<Exclude<PermissionDomain, 'inFileEdits'>, FileDomainPolicy> = {
    fileCreateAndOpen,
    fileRenameAndMove,
    editOtherFiles,
    fileDelete,
    folderDelete,
  };

  return (
    <div data-testid="ai-permissions-settings" className="flex flex-col gap-6">
      {/* Header & Reset */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Autonomous AI Authority &amp; Permissions
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Control what the AI can edit inside open documents and manage across your workspace filesystem.
          </p>
        </div>
        <button
          type="button"
          data-testid="ai-permissions-reset-btn"
          onClick={resetDefaults}
          className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors shrink-0"
        >
          <RotateCcw size={13} />
          <span>Reset Defaults</span>
        </button>
      </div>

      {/* Authority Preset Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {PRESET_CARDS.map((card) => {
          const isSelected = preset === card.id;
          return (
            <button
              key={card.id}
              type="button"
              data-testid={`ai-preset-card-${card.id}`}
              onClick={() => applyPreset(card.id)}
              className={`cursor-pointer flex flex-col text-left p-4 rounded-xl border-2 transition-all bg-[var(--bg-surface)] ${
                isSelected
                  ? 'border-[var(--accent-primary)] shadow-md ring-2 ring-[var(--accent-primary)]/20'
                  : 'border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/50 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  {card.icon}
                  <span className="font-semibold text-sm text-[var(--text-primary)]">
                    {card.title}
                  </span>
                </div>
                {isSelected && (
                  <span className="flex items-center gap-1 text-[10px] font-semibold text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-2 py-0.5 rounded-full">
                    <Check size={11} /> Active
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                {card.subtitle}
              </p>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {card.description}
              </p>
            </button>
          );
        })}
      </div>

      {preset === 'custom' && (
        <div
          data-testid="ai-preset-custom-badge"
          className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full text-xs font-medium bg-[var(--accent-subtle)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/30"
        >
          <SlidersHorizontal size={13} />
          <span>Custom permission profile active</span>
        </div>
      )}

      {/* Turbo Full-Authority Toggle */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-[var(--status-warning-bg)] text-[var(--status-warning)] shrink-0 mt-0.5">
              <Zap size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Turbo Mode (Full AI Authority)
                </h3>
                {turboMode && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-[var(--status-warning-border)]">
                    Enabled
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Automatically approve all AI file operations, including file and folder deletions, without confirmation dialogs.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={turboMode}
            aria-label="Toggle Turbo Mode (Full AI Authority)"
            data-testid="ai-turbo-mode-toggle"
            onClick={() => setTurboMode(!turboMode)}
            className={`cursor-pointer relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              turboMode ? 'bg-[var(--status-warning)]' : 'bg-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-[var(--bg-surface)] shadow transition-transform ${
                turboMode ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {turboMode && (
          <div
            role="alert"
            data-testid="ai-turbo-warning"
            className="flex items-start gap-2.5 rounded-lg bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] px-3 py-2 text-xs text-[var(--status-warning)]"
          >
            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[var(--status-warning)]" />
            <span>
              <strong>Full authority active:</strong> AI commands can delete files and folders on disk immediately without asking for confirmation.
            </span>
          </div>
        )}
      </div>

      {/* Granular Permission Matrix */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
        <div className="px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Granular Operation Permissions
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Fine-tune individual capabilities. Modifying any setting switches the profile to Custom.
          </p>
        </div>

        {/* In-File AI Edits */}
        <div className="px-4 py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              In-File AI Edits &amp; Formatting
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Apply text rewrites, headings, lists, bold/italic, and block changes inside the active document.
            </div>
          </div>
          <select
            aria-label="In-File AI Edits permission"
            data-testid="permission-select-inFileEdits"
            value={turboMode ? 'auto_apply' : inFileEdits}
            disabled={turboMode}
            onChange={(e) =>
              setDomainPermission('inFileEdits', e.target.value as InFileEditPolicy)
            }
            className="cursor-pointer h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
          >
            <option value="auto_apply">Auto-apply (with Undo All)</option>
            <option value="review_first">Review First (Proposal Diff)</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>

        {/* File & Folder Domains */}
        {FILE_DOMAIN_ROWS.map((row) => (
          <div
            key={row.domain}
            className="px-4 py-3 flex items-center justify-between gap-4"
          >
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <span>{row.label}</span>
                {row.destructive && (
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--status-error-bg)] text-[var(--status-error)] border border-[var(--status-error-border)]">
                    Destructive
                  </span>
                )}
              </div>
              <div className="text-xs text-[var(--text-muted)]">{row.description}</div>
            </div>
            <select
              aria-label={`${row.label} permission`}
              data-testid={`permission-select-${row.domain}`}
              value={turboMode ? 'allow' : fileDomainValues[row.domain]}
              disabled={turboMode}
              onChange={(e) =>
                setDomainPermission(row.domain, e.target.value as FileDomainPolicy)
              }
              className="cursor-pointer h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-60"
            >
              <option value="allow">Allow Automatically</option>
              <option value="ask">Ask Confirmation</option>
              <option value="deny">Deny</option>
            </select>
          </div>
        ))}
      </div>

      {/* Agent Behavior & Visual Feedback */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
        <div className="px-4 py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Max Autonomous Steps per Prompt
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Maximum read-then-act iterations the AI can take in a single prompt (1–25).
            </div>
          </div>
          <input
            type="number"
            min={1}
            max={25}
            aria-label="Max Autonomous Steps per Prompt"
            data-testid="ai-max-steps-input"
            value={maxAgentSteps}
            onChange={(e) => setMaxAgentSteps(Number(e.target.value))}
            className="w-20 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] text-center focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </div>

        <div className="px-4 py-3 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Highlight AI-Edited Blocks
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Show a subtle highlight on paragraphs and headings modified by AI until you click Keep or Undo All.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showEditHighlights}
            aria-label="Toggle AI-Edited Block Highlights"
            data-testid="ai-edit-highlights-toggle"
            onClick={() => setShowEditHighlights(!showEditHighlights)}
            className={`cursor-pointer relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              showEditHighlights ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-subtle)]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-[var(--bg-surface)] shadow transition-transform ${
                showEditHighlights ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
};
