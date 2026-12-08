import React, { useMemo } from 'react';
import { computeWordDiff } from '../../core/diff/wordDiff';
import type { DiffChunk } from '../../core/diff/wordDiff';

export interface WordDiffViewProps {
  original: string;
  proposed: string;
  className?: string;
}

export const WordDiffView: React.FC<WordDiffViewProps> = ({
  original,
  proposed,
  className = '',
}) => {
  const chunks: DiffChunk[] = useMemo(
    () => computeWordDiff(original, proposed),
    [original, proposed],
  );

  return (
    <div className={`font-serif text-sm leading-relaxed whitespace-pre-wrap ${className}`}>
      {chunks.map((chunk, index) => {
        if (chunk.type === 'added') {
          return (
            <span
              key={index}
              data-diff-type="added"
              className="bg-[var(--status-success-bg)] text-[var(--status-success)] font-medium px-0.5 rounded-xs"
            >
              {chunk.value}
            </span>
          );
        }
        if (chunk.type === 'removed') {
          return (
            <span
              key={index}
              data-diff-type="removed"
              className="bg-[var(--status-error-bg)] text-[var(--status-error)] line-through px-0.5 rounded-xs opacity-80"
            >
              {chunk.value}
            </span>
          );
        }
        return (
          <span key={index} data-diff-type="unchanged" className="text-[var(--text-primary)]">
            {chunk.value}
          </span>
        );
      })}
    </div>
  );
};
