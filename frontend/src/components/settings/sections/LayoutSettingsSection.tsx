import React from 'react';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingNumberInput,
  SettingRow,
  SettingSelect,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

export const LayoutSettingsSection: React.FC = () => {
  const layout = useSettingsStore((s) => s.layout);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const setLayoutMode = useUIStore((s) => s.setLayoutMode);
  const setPageSize = useUIStore((s) => s.setPageSize);
  const addToast = useToastStore((s) => s.addToast);

  return (
    <div data-testid="layout-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Page Layout & Pagination"
        description="Configure page geometry, margins, visual page gap, and orphan heading thresholds."
        onReset={() => {
          resetSection('layout');
          addToast('Page layout settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-layout-settings-btn"
      />

      <SettingsGroupCard title="Default Paper & Flow Mode">
        <SettingRow
          label="Default View Mode"
          description="Choose between paginated sheets or a continuous vertically expanding page."
          htmlFor="setting-layout-mode"
        >
          <SettingSelect
            id="setting-layout-mode"
            testId="select-layout-default-mode"
            ariaLabel="Default View Mode"
            value={layout.defaultLayoutMode}
            options={[
              { value: 'paginated', label: 'Paginated Pages' },
              { value: 'continuous', label: 'Continuous Scroll' },
            ]}
            onChange={(val) => {
              updateSection('layout', { defaultLayoutMode: val });
              setLayoutMode(val);
            }}
          />
        </SettingRow>

        <SettingRow
          label="Default Paper Size"
          description="Physical paper dimensions for paginated layout and exports."
          htmlFor="setting-layout-page-size"
        >
          <SettingSelect
            id="setting-layout-page-size"
            testId="select-layout-page-size"
            ariaLabel="Default Paper Size"
            value={layout.defaultPageSize}
            options={[
              { value: 'A4', label: 'A4 (210 × 297 mm)' },
              { value: 'Letter', label: 'US Letter (8.5 × 11 in)' },
            ]}
            onChange={(val) => {
              updateSection('layout', { defaultPageSize: val });
              setPageSize(val);
            }}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard
        title="Page Margins (24–144 px)"
        description="Adjust writable margins for paginated sheets (72 px ≈ 0.75 in at 96 DPI)."
      >
        <div className="flex flex-wrap items-center gap-1.5 pb-2">
          {[48, 72, 96].map((preset) => (
            <button
              key={preset}
              type="button"
              data-testid={`margin-preset-${preset}`}
              onClick={() =>
                updateSection('layout', {
                  marginTopPx: preset,
                  marginBottomPx: preset,
                  marginLeftPx: preset,
                  marginRightPx: preset,
                })
              }
              className="px-2.5 py-1 rounded-md text-[11px] font-mono border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Uniform {preset}px
            </button>
          ))}
        </div>

        <SettingRow label="Top Margin" htmlFor="setting-margin-top">
          <SettingNumberInput
            id="setting-margin-top"
            testId="input-margin-top"
            ariaLabel="Top Margin"
            value={layout.marginTopPx}
            min={24}
            max={144}
            step={4}
            unit="px"
            onChange={(val) => updateSection('layout', { marginTopPx: val })}
          />
        </SettingRow>

        <SettingRow label="Bottom Margin" htmlFor="setting-margin-bottom">
          <SettingNumberInput
            id="setting-margin-bottom"
            testId="input-margin-bottom"
            ariaLabel="Bottom Margin"
            value={layout.marginBottomPx}
            min={24}
            max={144}
            step={4}
            unit="px"
            onChange={(val) => updateSection('layout', { marginBottomPx: val })}
          />
        </SettingRow>

        <SettingRow label="Left Margin" htmlFor="setting-margin-left">
          <SettingNumberInput
            id="setting-margin-left"
            testId="input-margin-left"
            ariaLabel="Left Margin"
            value={layout.marginLeftPx}
            min={24}
            max={144}
            step={4}
            unit="px"
            onChange={(val) => updateSection('layout', { marginLeftPx: val })}
          />
        </SettingRow>

        <SettingRow label="Right Margin" htmlFor="setting-margin-right">
          <SettingNumberInput
            id="setting-margin-right"
            testId="input-margin-right"
            ariaLabel="Right Margin"
            value={layout.marginRightPx}
            min={24}
            max={144}
            step={4}
            unit="px"
            onChange={(val) => updateSection('layout', { marginRightPx: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      <SettingsGroupCard title="Pagination Spacing">
        <SettingRow
          label="Gap Between Pages"
          description="Visual desk spacing between consecutive pages (8–64 px)."
          htmlFor="setting-page-gap"
        >
          <SettingNumberInput
            id="setting-page-gap"
            testId="input-page-gap"
            ariaLabel="Gap Between Pages"
            value={layout.pageGapPx}
            min={8}
            max={64}
            step={4}
            unit="px"
            onChange={(val) => updateSection('layout', { pageGapPx: val })}
          />
        </SettingRow>

        <SettingRow
          label="Heading Orphan Threshold"
          description="Minimum remaining space on a page required to keep a heading before pushing it to the next page (40–240 px)."
          htmlFor="setting-orphan-threshold"
        >
          <SettingNumberInput
            id="setting-orphan-threshold"
            testId="input-orphan-threshold"
            ariaLabel="Heading Orphan Threshold"
            value={layout.headingOrphanThresholdPx}
            min={40}
            max={240}
            step={10}
            unit="px"
            onChange={(val) => updateSection('layout', { headingOrphanThresholdPx: val })}
          />
        </SettingRow>
      </SettingsGroupCard>
    </div>
  );
};
