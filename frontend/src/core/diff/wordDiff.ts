import { diffWordsWithSpace } from 'diff';

export interface DiffChunk {
  type: 'added' | 'removed' | 'unchanged';
  value: string;
}

/**
 * Computes deterministic word-level differences between original and proposed text,
 * preserving whitespace and punctuation formatting.
 */
export function computeWordDiff(original: string, proposed: string): DiffChunk[] {
  if (!original && !proposed) {
    return [];
  }
  if (!original) {
    return [{ type: 'added', value: proposed }];
  }
  if (!proposed) {
    return [{ type: 'removed', value: original }];
  }

  const changes = diffWordsWithSpace(original, proposed);
  return changes.map((change) => ({
    type: change.added ? 'added' : change.removed ? 'removed' : 'unchanged',
    value: change.value,
  }));
}
