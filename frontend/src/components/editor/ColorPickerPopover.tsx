import React from 'react';
import { Eraser } from 'lucide-react';

export interface ColorPickerPopoverProps {
  mode: 'text' | 'highlight';
  activeColor?: string;
  onSelectColor: (color: string | null) => void;
}

const TEXT_COLOR_SWATCHES = [
  '#202124', '#5F6368', '#9AA0A6', '#D93025', '#E37400', '#F9AB00', '#1E8E3E', '#1A73E8',
  '#9334E6', '#E52592', '#8C1D18', '#B06000', '#137333', '#185ABC', '#681DA8', '#4A5568',
];

const HIGHLIGHT_COLOR_SWATCHES = [
  '#FEF08A', '#FDE047', '#BBF7D0', '#BFDBFE', '#E9D5FF', '#FBCFE8', '#FED7AA', '#FECACA',
  '#CCFBF1', '#E0E7FF', '#F3E8FF', '#FCE7F3', '#FEF3C7', '#E2E8F0', '#DCFCE7', '#FFE4E6',
];

export const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({
  mode,
  activeColor,
  onSelectColor,
}) => {
  const swatches = mode === 'text' ? TEXT_COLOR_SWATCHES : HIGHLIGHT_COLOR_SWATCHES;

  return (
    <div
      role="menu"
      data-testid={`color-picker-${mode}`}
      className="absolute left-0 top-full mt-1 w-52 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl p-2 z-50 text-xs"
    >
      <div className="flex items-center justify-between mb-1.5 px-0.5">
        <span className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
          {mode === 'text' ? 'Text color' : 'Highlight'}
        </span>
        <button
          type="button"
          role="menuitem"
          data-testid={`color-picker-${mode}-reset`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSelectColor(null)}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] cursor-pointer"
        >
          <Eraser size={11} />
          <span>None</span>
        </button>
      </div>

      <div className="grid grid-cols-8 gap-1">
        {swatches.map((hex) => {
          const isSelected = activeColor?.toLowerCase() === hex.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelectColor(hex)}
              title={hex}
              aria-label={`${mode === 'text' ? 'Text' : 'Highlight'} color ${hex}`}
              style={{ backgroundColor: hex }}
              className={`w-5 h-5 rounded-sm border transition-transform hover:scale-110 cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/40'
                  : 'border-[var(--border-subtle)]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
};
