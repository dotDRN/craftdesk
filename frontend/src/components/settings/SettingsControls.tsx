import React from 'react';
import { RotateCcw } from 'lucide-react';

export interface SettingsSectionHeaderProps {
  title: string;
  description: string;
  onReset?: () => void;
  resetLabel?: string;
  resetTestId?: string;
}

export const SettingsSectionHeader: React.FC<SettingsSectionHeaderProps> = ({
  title,
  description,
  onReset,
  resetLabel = 'Reset section',
  resetTestId,
}) => (
  <div className="flex items-start justify-between gap-4 pb-3 border-b border-[var(--border-subtle)]">
    <div>
      <h2 className="text-lg font-bold text-[var(--text-primary)]">{title}</h2>
      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{description}</p>
    </div>
    {onReset && (
      <button
        type="button"
        onClick={onReset}
        data-testid={resetTestId}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors shrink-0 cursor-pointer"
      >
        <RotateCcw size={12} />
        <span>{resetLabel}</span>
      </button>
    )}
  </div>
);

export interface SettingsGroupCardProps {
  title?: string;
  description?: string;
  children: React.ReactNode;
}

export const SettingsGroupCard: React.FC<SettingsGroupCardProps> = ({
  title,
  description,
  children,
}) => (
  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3">
    {(title || description) && (
      <div className="pb-2 border-b border-[var(--border-subtle)]/70">
        {title && <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>}
        {description && (
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">{description}</p>
        )}
      </div>
    )}
    <div className="divide-y divide-[var(--border-subtle)]/60 flex flex-col">{children}</div>
  </div>
);

export interface SettingRowProps {
  label: string;
  description?: string;
  children: React.ReactNode;
  htmlFor?: string;
}

export const SettingRow: React.FC<SettingRowProps> = ({
  label,
  description,
  children,
  htmlFor,
}) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
    <div className="min-w-0 flex-1 pr-2">
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className="text-xs font-semibold text-[var(--text-primary)] cursor-pointer block"
        >
          {label}
        </label>
      ) : (
        <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
      )}
      {description && (
        <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-relaxed">{description}</p>
      )}
    </div>
    <div className="shrink-0 flex items-center gap-2">{children}</div>
  </div>
);

export interface SettingToggleProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  testId?: string;
  disabled?: boolean;
}

export const SettingToggle: React.FC<SettingToggleProps> = ({
  id,
  checked,
  onChange,
  ariaLabel,
  testId,
  disabled,
}) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    data-testid={testId}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus:outline-none disabled:opacity-50 ${
      checked ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-subtle)]'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-150 ${
        checked ? 'translate-x-4' : 'translate-x-0'
      }`}
    />
  </button>
);

export interface SettingNumberInputProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  ariaLabel: string;
  testId?: string;
  disabled?: boolean;
}

export const SettingNumberInput: React.FC<SettingNumberInputProps> = ({
  id,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  ariaLabel,
  testId,
  disabled,
}) => (
  <div className="flex items-center gap-1.5">
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        if (Number.isFinite(parsed)) {
          onChange(parsed);
        }
      }}
      className="w-24 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-mono text-[var(--text-primary)] text-right focus:outline-none focus:border-[var(--accent-primary)] disabled:opacity-50"
    />
    {unit && <span className="text-[11px] font-mono text-[var(--text-muted)]">{unit}</span>}
  </div>
);

export interface SettingSliderProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  ariaLabel: string;
  testId?: string;
}

export const SettingSlider: React.FC<SettingSliderProps> = ({
  id,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
  ariaLabel,
  testId,
}) => (
  <div className="flex items-center gap-3 min-w-[180px]">
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel}
      data-testid={testId}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-32 accent-[var(--accent-primary)] cursor-pointer"
    />
    <span className="text-xs font-mono font-semibold text-[var(--text-primary)] w-12 text-right">
      {value}
      {suffix}
    </span>
  </div>
);

export interface SettingSelectProps<T extends string> {
  id?: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
  testId?: string;
}

export function SettingSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  testId,
}: SettingSelectProps<T>) {
  return (
    <select
      id={id}
      value={value}
      aria-label={ariaLabel}
      data-testid={testId}
      onChange={(e) => onChange(e.target.value as T)}
      className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] cursor-pointer"
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
