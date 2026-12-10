import React from 'react';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingNumberInput,
  SettingRow,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

export const AIContextSettingsSection: React.FC = () => {
  const ai = useSettingsStore((s) => s.ai);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const setMaxTokenLimit = useContextStore((s) => s.setMaxTokenLimit);
  const addToast = useToastStore((s) => s.addToast);

  return (
    <div data-testid="ai-context-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="AI & Context Budgets"
        description="Configure client-side context attachment limits, manuscript excerpt lengths, and AI file-read caps."
        onReset={() => {
          resetSection('ai');
          setMaxTokenLimit(useSettingsStore.getState().ai.maxContextTokens);
          addToast('AI & Context settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-ai-settings-btn"
      />

      <SettingsGroupCard title="Pinned Context & Upload Safety Limits">
        <SettingRow
          label="Context Attachment Token Budget"
          description="Target token ceiling for pinned and temporary context files attached to chat prompts (2,048–128,000)."
          htmlFor="setting-ai-max-context-tokens"
        >
          <SettingNumberInput
            id="setting-ai-max-context-tokens"
            testId="input-ai-max-context-tokens"
            ariaLabel="Context Attachment Token Budget"
            value={ai.maxContextTokens}
            min={2048}
            max={128000}
            step={1024}
            unit="tokens"
            onChange={(val) => {
              updateSection('ai', { maxContextTokens: val });
              setMaxTokenLimit(useSettingsStore.getState().ai.maxContextTokens);
            }}
          />
        </SettingRow>

        <SettingRow
          label="Maximum External File Size"
          description="Maximum binary size allowed when attaching external files to context (1–50 MB)."
          htmlFor="setting-ai-max-upload-mb"
        >
          <SettingNumberInput
            id="setting-ai-max-upload-mb"
            testId="input-ai-max-upload-mb"
            ariaLabel="Maximum External File Size"
            value={ai.maxUploadFileSizeMb}
            min={1}
            max={50}
            step={1}
            unit="MB"
            onChange={(val) => updateSection('ai', { maxUploadFileSizeMb: val })}
          />
        </SettingRow>

        <SettingRow
          label="Maximum Words Per Context File"
          description="Safety cap for total word count inside a single pinned context document (5,000–250,000 words)."
          htmlFor="setting-ai-max-file-words"
        >
          <SettingNumberInput
            id="setting-ai-max-file-words"
            testId="input-ai-max-file-words"
            ariaLabel="Maximum Words Per Context File"
            value={ai.maxContextFileWords}
            min={5000}
            max={250000}
            step={5000}
            unit="words"
            onChange={(val) => updateSection('ai', { maxContextFileWords: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Active Document & Agent Read Limits">
        <SettingRow
          label="Active Document Excerpt Cap"
          description="Maximum characters included from the active document snapshot per AI request (4,000–128,000)."
          htmlFor="setting-ai-active-excerpt"
        >
          <SettingNumberInput
            id="setting-ai-active-excerpt"
            testId="input-ai-active-excerpt"
            ariaLabel="Active Document Excerpt Cap"
            value={ai.activeDocExcerptChars}
            min={4000}
            max={128000}
            step={2000}
            unit="chars"
            onChange={(val) => updateSection('ai', { activeDocExcerptChars: val })}
          />
        </SettingRow>

        <SettingRow
          label="Other Open Tabs Excerpt Cap"
          description="Maximum characters summarized from each additional open editor tab (1,000–32,000)."
          htmlFor="setting-ai-other-tabs-excerpt"
        >
          <SettingNumberInput
            id="setting-ai-other-tabs-excerpt"
            testId="input-ai-other-tabs-excerpt"
            ariaLabel="Other Open Tabs Excerpt Cap"
            value={ai.otherTabsExcerptChars}
            min={1000}
            max={32000}
            step={500}
            unit="chars"
            onChange={(val) => updateSection('ai', { otherTabsExcerptChars: val })}
          />
        </SettingRow>

        <SettingRow
          label="AI Tool read_file Max Characters"
          description="Maximum characters returned when the autonomous AI executes read_file (4,000–64,000)."
          htmlFor="setting-ai-read-file-chars"
        >
          <SettingNumberInput
            id="setting-ai-read-file-chars"
            testId="input-ai-read-file-chars"
            ariaLabel="AI Tool read_file Max Characters"
            value={ai.readFileMaxChars}
            min={4000}
            max={64000}
            step={2000}
            unit="chars"
            onChange={(val) => updateSection('ai', { readFileMaxChars: val })}
          />
        </SettingRow>

        <SettingRow
          label="Preferred Retrieval Top-K"
          description="Default number of workspace chunks requested by client retrieval queries (2–24)."
          htmlFor="setting-ai-retrieval-topk"
        >
          <SettingNumberInput
            id="setting-ai-retrieval-topk"
            testId="input-ai-retrieval-topk"
            ariaLabel="Preferred Retrieval Top-K"
            value={ai.retrievalTopK}
            min={2}
            max={24}
            step={1}
            unit="chunks"
            onChange={(val) => updateSection('ai', { retrievalTopK: val })}
          />
        </SettingRow>
      </SettingsGroupCard>
    </div>
  );
};
