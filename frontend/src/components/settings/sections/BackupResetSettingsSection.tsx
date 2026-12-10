import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, RotateCcw, Upload } from 'lucide-react';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useToastStore } from '../../../stores/useToastStore';
import { SettingsGroupCard, SettingsSectionHeader } from '../SettingsControls';

export const BackupResetSettingsSection: React.FC = () => {
  const exportSettingsJson = useSettingsStore((s) => s.exportSettingsJson);
  const importSettingsJson = useSettingsStore((s) => s.importSettingsJson);
  const resetAll = useSettingsStore((s) => s.resetAll);
  const addToast = useToastStore((s) => s.addToast);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const handleExport = () => {
    const json = exportSettingsJson();
    const blob = new Blob([json], { type: 'application/json' });
    if (typeof URL.createObjectURL === 'function') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `writing-studio-settings-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    addToast('Exported settings JSON', { type: 'success' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const result = importSettingsJson(text);
      if (result.ok) {
        addToast('Imported and applied settings successfully', { type: 'success' });
      } else {
        setImportError(result.error || 'Invalid settings file.');
      }
    } catch (err: any) {
      setImportError(err?.message || 'Failed to read settings file.');
    }
  };

  const handleResetAll = () => {
    resetAll();
    setConfirmResetAll(false);
    addToast('All global studio settings restored to factory defaults', { type: 'info' });
  };

  return (
    <div data-testid="backup-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Backup & Reset"
        description="Export your global studio configuration as portable JSON, import settings, or restore factory defaults."
      />

      <SettingsGroupCard
        title="Export & Import Configuration"
        description="Includes theme selection and all General, Appearance, Editor, Layout, Files, and AI Context settings. Does not include API keys or project-specific permissions."
      >
        <div className="flex flex-wrap items-center gap-3 py-1">
          <button
            type="button"
            onClick={handleExport}
            data-testid="export-settings-json-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
          >
            <Download size={14} />
            <span>Export Settings (JSON)</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="import-settings-json-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            <Upload size={14} />
            <span>Import Settings (JSON)</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            data-testid="import-settings-file-input"
            className="hidden"
          />
        </div>

        {importError && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)]"
          >
            {importError}
          </div>
        )}
      </SettingsGroupCard>

      <SettingsGroupCard
        title="Factory Reset"
        description="Restore all frontend studio preferences back to default values. Backend engine defaults and AI provider profiles remain untouched."
      >
        <div className="py-1">
          {confirmResetAll ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs text-[var(--status-error)] font-medium flex items-center gap-1.5">
                <AlertTriangle size={14} /> Reset all global settings to defaults?
              </span>
              <button
                type="button"
                onClick={handleResetAll}
                data-testid="confirm-reset-all-settings-btn"
                className="px-3 py-1.5 rounded-lg bg-[var(--status-error)] text-white text-xs font-semibold cursor-pointer"
              >
                Yes, Reset All
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              data-testid="reset-all-settings-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--status-error)] border border-[var(--status-error-border)]/60 hover:bg-[var(--status-error-bg)] cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset All Frontend Settings</span>
            </button>
          )}
        </div>
      </SettingsGroupCard>
    </div>
  );
};
