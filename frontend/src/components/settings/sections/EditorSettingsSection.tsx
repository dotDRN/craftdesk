import React from 'react';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingNumberInput,
  SettingRow,
  SettingSelect,
  SettingToggle,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

const FONT_FAMILY_OPTIONS = [
  { value: 'Inter, system-ui, sans-serif', label: 'Sans Serif (Inter / System)' },
  { value: 'Georgia, Cambria, "Times New Roman", serif', label: 'Classic Serif (Georgia)' },
  { value: '"Merriweather", Georgia, serif', label: 'Editorial Serif (Merriweather)' },
  { value: '"JetBrains Mono", Consolas, monospace', label: 'Monospace (JetBrains Mono)' },
];

export const EditorSettingsSection: React.FC = () => {
  const editor = useSettingsStore((s) => s.editor);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const addToast = useToastStore((s) => s.addToast);

  return (
    <div data-testid="editor-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Editor & Writing"
        description="Typography defaults, canvas zoom bounds, spellchecking, and reading/speaking speed calculators."
        onReset={() => {
          resetSection('editor');
          addToast('Editor settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-editor-settings-btn"
      />

      <SettingsGroupCard title="Manuscript Typography">
        <SettingRow
          label="Default Font Family"
          description="Default typeface applied to document prose inside the editor sheet."
          htmlFor="setting-editor-font-family"
        >
          <SettingSelect
            id="setting-editor-font-family"
            testId="select-editor-font-family"
            ariaLabel="Default Font Family"
            value={editor.defaultFontFamily}
            options={FONT_FAMILY_OPTIONS}
            onChange={(val) => updateSection('editor', { defaultFontFamily: val })}
          />
        </SettingRow>

        <SettingRow
          label="Default Font Size"
          description="Base manuscript font size in points (8–36 pt)."
          htmlFor="setting-editor-font-size"
        >
          <SettingNumberInput
            id="setting-editor-font-size"
            testId="input-editor-font-size"
            ariaLabel="Default Font Size"
            value={editor.defaultFontSizePt}
            min={8}
            max={36}
            step={1}
            unit="pt"
            onChange={(val) => updateSection('editor', { defaultFontSizePt: val })}
          />
        </SettingRow>

        <SettingRow
          label="Line Spacing"
          description="Multiplier for vertical line height in document paragraphs (1.0–3.0)."
          htmlFor="setting-editor-line-spacing"
        >
          <SettingNumberInput
            id="setting-editor-line-spacing"
            testId="input-editor-line-spacing"
            ariaLabel="Line Spacing"
            value={editor.defaultLineSpacing}
            min={1.0}
            max={3.0}
            step={0.1}
            unit="×"
            onChange={(val) => updateSection('editor', { defaultLineSpacing: val })}
          />
        </SettingRow>

        <SettingRow
          label="Continuous Mode Max Width"
          description="Maximum width of the writing sheet when in Continuous Scroll mode (560–1200 px)."
          htmlFor="setting-editor-continuous-width"
        >
          <SettingNumberInput
            id="setting-editor-continuous-width"
            testId="input-editor-continuous-width"
            ariaLabel="Continuous Mode Max Width"
            value={editor.continuousMaxWidthPx}
            min={560}
            max={1200}
            step={24}
            unit="px"
            onChange={(val) => updateSection('editor', { continuousMaxWidthPx: val })}
          />
        </SettingRow>

        <SettingRow
          label="Enable Spellcheck"
          description="Allow the runtime spellchecker to underline misspelled words in the editor."
          htmlFor="setting-editor-spellcheck"
        >
          <SettingToggle
            id="setting-editor-spellcheck"
            testId="toggle-editor-spellcheck"
            ariaLabel="Enable Spellcheck"
            checked={editor.spellCheck}
            onChange={(checked) => updateSection('editor', { spellCheck: checked })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Document Canvas Zoom">
        <SettingRow
          label="Default Document Zoom"
          description="Starting zoom percentage for document pages."
          htmlFor="setting-editor-default-zoom"
        >
          <SettingNumberInput
            id="setting-editor-default-zoom"
            testId="input-editor-default-zoom"
            ariaLabel="Default Document Zoom"
            value={editor.defaultZoom}
            min={editor.minZoom}
            max={editor.maxZoom}
            step={5}
            unit="%"
            onChange={(val) => updateSection('editor', { defaultZoom: val })}
          />
        </SettingRow>

        <SettingRow
          label="Minimum / Maximum Zoom Bounds"
          description="Lower and upper document canvas zoom limits (50–250%)."
        >
          <div className="flex items-center gap-2">
            <SettingNumberInput
              id="setting-editor-min-zoom"
              testId="input-editor-min-zoom"
              ariaLabel="Minimum Document Zoom"
              value={editor.minZoom}
              min={50}
              max={100}
              step={5}
              unit="% min"
              onChange={(val) => updateSection('editor', { minZoom: val })}
            />
            <SettingNumberInput
              id="setting-editor-max-zoom"
              testId="input-editor-max-zoom"
              ariaLabel="Maximum Document Zoom"
              value={editor.maxZoom}
              min={110}
              max={250}
              step={10}
              unit="% max"
              onChange={(val) => updateSection('editor', { maxZoom: val })}
            />
          </div>
        </SettingRow>

        <SettingRow
          label="Zoom Step Increment"
          description="How much document zoom changes per step via View menu or keyboard."
          htmlFor="setting-editor-zoom-step"
        >
          <SettingSelect
            id="setting-editor-zoom-step"
            testId="select-editor-zoom-step"
            ariaLabel="Zoom Step Increment"
            value={String(editor.zoomStep) as '5' | '10' | '25'}
            options={[
              { value: '5', label: '5% per step' },
              { value: '10', label: '10% per step' },
              { value: '25', label: '25% per step' },
            ]}
            onChange={(val) => updateSection('editor', { zoomStep: Number(val) as 5 | 10 | 25 })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Reading & Speaking Statistics">
        <SettingRow
          label="Reading Speed"
          description="Words per minute used to estimate reading time in the Status Bar and Stats modal (100–500 WPM)."
          htmlFor="setting-editor-reading-wpm"
        >
          <SettingNumberInput
            id="setting-editor-reading-wpm"
            testId="input-editor-reading-wpm"
            ariaLabel="Reading Speed"
            value={editor.readingSpeedWpm}
            min={100}
            max={500}
            step={10}
            unit="WPM"
            onChange={(val) => updateSection('editor', { readingSpeedWpm: val })}
          />
        </SettingRow>

        <SettingRow
          label="Speaking Speed"
          description="Words per minute used to estimate read-aloud / narration duration in Stats (80–250 WPM)."
          htmlFor="setting-editor-speaking-wpm"
        >
          <SettingNumberInput
            id="setting-editor-speaking-wpm"
            testId="input-editor-speaking-wpm"
            ariaLabel="Speaking Speed"
            value={editor.speakingSpeedWpm}
            min={80}
            max={250}
            step={10}
            unit="WPM"
            onChange={(val) => updateSection('editor', { speakingSpeedWpm: val })}
          />
        </SettingRow>
      </SettingsGroupCard>
    </div>
  );
};
