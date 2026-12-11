import React, { useState } from 'react';

export interface TableGridPickerProps {
  onSelectDimensions: (rows: number, columns: number) => void;
  maxRows?: number;
  maxCols?: number;
}

export const TableGridPicker: React.FC<TableGridPickerProps> = ({
  onSelectDimensions,
  maxRows = 8,
  maxCols = 10,
}) => {
  const [hoverRow, setHoverRow] = useState(0);
  const [hoverCol, setHoverCol] = useState(0);

  return (
    <div
      data-testid="table-grid-picker"
      className="p-2 select-none"
      onMouseLeave={() => {
        setHoverRow(0);
        setHoverCol(0);
      }}
    >
      <div className="flex items-center justify-between mb-1.5 text-[11px] text-[var(--text-secondary)]">
        <span className="font-medium">Insert Table</span>
        <span className="font-mono text-[10px] text-[var(--accent-text)]">
          {hoverRow > 0 && hoverCol > 0 ? `${hoverRow} × ${hoverCol}` : 'Select size'}
        </span>
      </div>

      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${maxCols}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: maxRows * maxCols }).map((_, idx) => {
          const r = Math.floor(idx / maxCols) + 1;
          const c = (idx % maxCols) + 1;
          const isActive = r <= hoverRow && c <= hoverCol;
          return (
            <button
              key={`${r}-${c}`}
              type="button"
              role="menuitem"
              data-testid={`table-grid-cell-${r}-${c}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => {
                setHoverRow(r);
                setHoverCol(c);
              }}
              onClick={() => onSelectDimensions(r, c)}
              aria-label={`Insert ${r} by ${c} table`}
              className={`w-3.5 h-3.5 rounded-[2px] border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[var(--accent-subtle)] border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[var(--accent-primary)]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
};
