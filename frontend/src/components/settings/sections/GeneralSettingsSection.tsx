import React from 'react';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingNumberInput,
  SettingRow,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

export const GeneralSettingsSection: React.FC = () => {
  const general = useSettingsStore((s) => s.general);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const addToast = useToastStore((s) => s.addToast);

  return (
    <div data-testid="general-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="General"
        description="Workspace history, notifications, and cross-project search behavior."
        onReset={() => {
          resetSection('general');
          addToast('General settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-general-settings-btn"
      />

      <SettingsGroupCard title="Workspace & Recents">
        <SettingRow
          label="Maximum Recent Projects"
          description="Maximum number of recent workspaces remembered on the Home screen and File menu (5–100)."
          htmlFor="setting-max-recent-projects"
        >
          <SettingNumberInput
            id="setting-max-recent-projects"
            testId="input-max-recent-projects"
            ariaLabel="Maximum Recent Projects"
            value={general.maxRecentProjects}
            min={5}
            max={100}
            step={1}
            unit="projects"
            onChange={(val) => updateSection('general', { maxRecentProjects: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Notifications (Toasts)">
        <SettingRow
          label="Notification Duration"
          description="How long status toast notifications remain visible before auto-dismissing (1,500–10,000 ms)."
          htmlFor="setting-toast-duration"
        >
          <SettingNumberInput
            id="setting-toast-duration"
            testId="input-toast-duration"
            ariaLabel="Notification Duration"
            value={general.toastDurationMs}
            min={1500}
            max={10000}
            step={250}
            unit="ms"
            onChange={(val) => updateSection('general', { toastDurationMs: val })}
          />
        </SettingRow>

        <SettingRow
          label="Max Simultaneous Toasts"
          description="Maximum stacked toast notifications displayed at once (1–8)."
          htmlFor="setting-max-toasts"
        >
          <SettingNumberInput
            id="setting-max-toasts"
            testId="input-max-toasts"
            ariaLabel="Max Simultaneous Toasts"
            value={general.maxVisibleToasts}
            min={1}
            max={8}
            step={1}
            onChange={(val) => updateSection('general', { maxVisibleToasts: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Workspace Search">
        <SettingRow
          label="Search Debounce Delay"
          description="Typing delay before scanning workspace files in the Search sidebar panel (50–600 ms)."
          htmlFor="setting-search-debounce"
        >
          <SettingNumberInput
            id="setting-search-debounce"
            testId="input-search-debounce"
            ariaLabel="Search Debounce Delay"
            value={general.searchDebounceMs}
            min={50}
            max={600}
            step={20}
            unit="ms"
            onChange={(val) => updateSection('general', { searchDebounceMs: val })}
          />
        </SettingRow>

        <SettingRow
          label="Max Matches Per File"
          description="Cap the number of search snippet results displayed per file (5–100)."
          htmlFor="setting-search-max-matches"
        >
          <SettingNumberInput
            id="setting-search-max-matches"
            testId="input-search-max-matches"
            ariaLabel="Max Matches Per File"
            value={general.searchMaxMatchesPerFile}
            min={5}
            max={100}
            step={1}
            unit="matches"
            onChange={(val) => updateSection('general', { searchMaxMatchesPerFile: val })}
          />
        </SettingRow>
      </SettingsGroupCard>
    </div>
  );
};
