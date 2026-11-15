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
              className="bg-green-100 text-green-800 font-medium px-0.5 rounded-xs"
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
              className="bg-red-100 text-red-800 line-through px-0.5 rounded-xs opacity-75"
            >
              {chunk.value}
            </span>
          );
        }
        return (
          <span key={index} data-diff-type="unchanged" className="text-gray-800">
            {chunk.value}
          </span>
        );
      })}
    </div>
  );
};
