import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, ShieldAlert, ServerCrash, RotateCcw } from 'lucide-react';
import {
  useSettingsStore,
  type BackendRuntimeSettings,
} from '../../../stores/useSettingsStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingNumberInput,
  SettingRow,
  SettingToggle,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

export const EngineSettingsSection: React.FC = () => {
  const backendSettings = useSettingsStore((s) => s.backendSettings);
  const backendLoading = useSettingsStore((s) => s.backendLoading);
  const backendSaving = useSettingsStore((s) => s.backendSaving);
  const backendError = useSettingsStore((s) => s.backendError);
  const fetchBackendSettings = useSettingsStore((s) => s.fetchBackendSettings);
  const updateBackendSettings = useSettingsStore((s) => s.updateBackendSettings);
  const resetBackendSettings = useSettingsStore((s) => s.resetBackendSettings);
  const addToast = useToastStore((s) => s.addToast);

  const [draft, setDraft] = useState<BackendRuntimeSettings | null>(backendSettings);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    void fetchBackendSettings();
  }, [fetchBackendSettings]);

  useEffect(() => {
    if (backendSettings) {
      setDraft(backendSettings);
    }
  }, [backendSettings]);

  const setField = <K extends keyof BackendRuntimeSettings>(
    key: K,
    value: BackendRuntimeSettings[K],
  ) => {
    setValidationError(null);
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleSave = async () => {
    if (!draft) return;
    if (draft.chunk_max_tokens < draft.chunk_target_tokens) {
      setValidationError(
        'Max Chunk Tokens must be greater than or equal to Target Chunk Tokens.',
      );
      return;
    }
    setValidationError(null);
    const ok = await updateBackendSettings(draft);
    if (ok) {
      addToast('Backend engine & retrieval defaults saved', { type: 'success' });
    }
  };

  const handleReset = async () => {
    setValidationError(null);
    const ok = await resetBackendSettings();
    if (ok) {
      addToast('Backend engine defaults restored', { type: 'info' });
    }
  };

  return (
    <div data-testid="engine-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Engine & Retrieval (Backend)"
        description="Safe, bounded backend runtime defaults persisted in SQLite for RAG chunking, context window sizing, web search, and streaming."
      />

      {/* Security Guardrail Notice */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
        <ShieldAlert size={15} className="text-[var(--accent-primary)] shrink-0 mt-0.5" />
        <span>
          Only validated, non-sensitive runtime parameters are exposed here. Database locations,
          encryption keys, API credentials, CORS origins, and server bindings remain protected and
          cannot be viewed or modified from this panel.
        </span>
      </div>

      {backendLoading && !draft && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-xs text-[var(--text-muted)]">
          Loading backend runtime configuration…
        </div>
      )}

      {backendError && !draft && (
        <div
          data-testid="engine-settings-offline"
          className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 flex items-center justify-between gap-3 text-xs text-[var(--status-error)]"
        >
          <div className="flex items-center gap-2">
            <ServerCrash size={16} className="shrink-0" />
            <span>{backendError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchBackendSettings()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer"
          >
            <RefreshCw size={12} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {draft && (
        <>
          <SettingsGroupCard title="Document Chunking & Hybrid Retrieval">
            <SettingRow
              label="Target Chunk Size"
              description="Preferred token target per structural document chunk when indexing files (150–1,000)."
              htmlFor="engine-chunk-target"
            >
              <SettingNumberInput
                id="engine-chunk-target"
                testId="input-engine-chunk-target"
                ariaLabel="Target Chunk Size"
                value={draft.chunk_target_tokens}
                min={150}
                max={1000}
                step={10}
                unit="tokens"
                onChange={(val) => setField('chunk_target_tokens', Math.round(val))}
              />
            </SettingRow>

            <SettingRow
              label="Maximum Chunk Size"
              description="Hard upper bound per indexed chunk; must be ≥ Target Chunk Size (200–1,500)."
              htmlFor="engine-chunk-max"
            >
              <SettingNumberInput
                id="engine-chunk-max"
                testId="input-engine-chunk-max"
                ariaLabel="Maximum Chunk Size"
                value={draft.chunk_max_tokens}
                min={200}
                max={1500}
                step={10}
                unit="tokens"
                onChange={(val) => setField('chunk_max_tokens', Math.round(val))}
              />
            </SettingRow>

            <SettingRow
              label="Default Retrieval Top-K"
              description="Default number of RAG chunks returned by project search (1–30)."
              htmlFor="engine-retrieval-topk"
            >
              <SettingNumberInput
                id="engine-retrieval-topk"
                testId="input-engine-retrieval-topk"
                ariaLabel="Default Retrieval Top-K"
                value={draft.retrieval_default_top_k}
                min={1}
                max={30}
                step={1}
                unit="chunks"
                onChange={(val) => setField('retrieval_default_top_k', Math.round(val))}
              />
            </SettingRow>

            <SettingRow
              label="Cross-Thread Brainstorm Recall"
              description="Automatically retrieve snippets from past conversations in the same project. Turn off to avoid old brainstorms influencing new scenes."
              htmlFor="engine-cross-thread-enabled"
            >
              <SettingToggle
                id="engine-cross-thread-enabled"
                testId="toggle-engine-cross-thread"
                ariaLabel="Cross-Thread Brainstorm Recall"
                checked={draft.cross_thread_memory_enabled ?? true}
                onChange={(checked) => setField('cross_thread_memory_enabled', checked)}
              />
            </SettingRow>

            <SettingRow
              label="Cross-Thread Recall Age Limit"
              description="Only pull past conversations updated within this many days (0 = unlimited, 30 recommended to prevent stale context)."
              htmlFor="engine-cross-thread-days"
            >
              <SettingNumberInput
                id="engine-cross-thread-days"
                testId="input-engine-cross-thread-days"
                ariaLabel="Cross-Thread Recall Age Limit"
                value={draft.cross_thread_max_age_days ?? 30}
                min={0}
                max={365}
                step={5}
                unit="days"
                disabled={!(draft.cross_thread_memory_enabled ?? true)}
                onChange={(val) => setField('cross_thread_max_age_days', Math.round(val))}
              />
            </SettingRow>
          </SettingsGroupCard>

          <SettingsGroupCard title="Model Budgeting, Web Search & Streaming">
            <SettingRow
              label="Fallback Model Context Window"
              description="Fallback context window size when a model profile does not specify one (2,048–200,000)."
              htmlFor="engine-context-window"
            >
              <SettingNumberInput
                id="engine-context-window"
                testId="input-engine-context-window"
                ariaLabel="Fallback Model Context Window"
                value={draft.default_model_context_window}
                min={2048}
                max={200000}
                step={1024}
                unit="tokens"
                onChange={(val) => setField('default_model_context_window', Math.round(val))}
              />
            </SettingRow>

            <SettingRow
              label="Web Search Max Results"
              description="Maximum search results retrieved per web-grounded research turn (1–10)."
              htmlFor="engine-web-results"
            >
              <SettingNumberInput
                id="engine-web-results"
                testId="input-engine-web-results"
                ariaLabel="Web Search Max Results"
                value={draft.web_search_max_results}
                min={1}
                max={10}
                step={1}
                unit="results"
                onChange={(val) => setField('web_search_max_results', Math.round(val))}
              />
            </SettingRow>

            <SettingRow
              label="Token Estimator Safety Margin"
              description="Conservative multiplier applied by the backend token budgeter (1.00–1.50)."
              htmlFor="engine-safety-margin"
            >
              <SettingNumberInput
                id="engine-safety-margin"
                testId="input-engine-safety-margin"
                ariaLabel="Token Estimator Safety Margin"
                value={draft.token_safety_margin}
                min={1.0}
                max={1.5}
                step={0.05}
                unit="×"
                onChange={(val) => setField('token_safety_margin', val)}
              />
            </SettingRow>

            <SettingRow
              label="Stream Idle Timeout"
              description="Seconds background indexers wait for foreground LLM streams to become idle (5–120 s)."
              htmlFor="engine-idle-timeout"
            >
              <SettingNumberInput
                id="engine-idle-timeout"
                testId="input-engine-idle-timeout"
                ariaLabel="Stream Idle Timeout"
                value={draft.stream_idle_timeout_sec}
                min={5}
                max={120}
                step={1}
                unit="sec"
                onChange={(val) => setField('stream_idle_timeout_sec', val)}
              />
            </SettingRow>

            <SettingRow
              label="Fallback Default Temperature"
              description="Sampling temperature used when an operation has no mode-specific override (0.0–2.0)."
              htmlFor="engine-temperature"
            >
              <SettingNumberInput
                id="engine-temperature"
                testId="input-engine-temperature"
                ariaLabel="Fallback Default Temperature"
                value={draft.default_temperature}
                min={0.0}
                max={2.0}
                step={0.05}
                onChange={(val) => setField('default_temperature', val)}
              />
            </SettingRow>
          </SettingsGroupCard>

          {(validationError || backendError) && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)]"
            >
              {validationError || backendError}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={backendSaving}
              onClick={() => void handleReset()}
              data-testid="reset-engine-settings-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer disabled:opacity-50"
            >
              <RotateCcw size={13} />
              <span>Reset Backend Defaults</span>
            </button>

            <button
              type="button"
              disabled={backendSaving}
              onClick={() => void handleSave()}
              data-testid="save-engine-settings-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
            >
              <Save size={13} />
              <span>{backendSaving ? 'Saving…' : 'Save Backend Settings'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
