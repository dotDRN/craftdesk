import { describe, it, expect } from 'vitest';
import { computeWordDiff } from '../wordDiff';

describe('wordDiff - Word-Level Difference Computation', () => {
  it('returns unchanged chunk for identical strings', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    const chunks = computeWordDiff(text, text);

    expect(chunks).toEqual([
      {
        type: 'unchanged',
        value: 'The quick brown fox jumps over the lazy dog.',
      },
    ]);
  });

  it('detects word additions with whitespace preserved', () => {
    const original = 'The cat sat on the mat.';
    const proposed = 'The fluffy black cat sat on the mat.';
    const chunks = computeWordDiff(original, proposed);

    const addedChunks = chunks.filter((c) => c.type === 'added');
    expect(addedChunks.length).toBeGreaterThan(0);
    expect(addedChunks.map((c) => c.value).join('')).toBe('fluffy black ');

    const removedChunks = chunks.filter((c) => c.type === 'removed');
    expect(removedChunks.length).toBe(0);
  });

  it('detects word deletions', () => {
    const original = 'The large ancient iron gate creaked open slowly.';
    const proposed = 'The gate creaked open.';
    const chunks = computeWordDiff(original, proposed);

    const removedChunks = chunks.filter((c) => c.type === 'removed');
    expect(removedChunks.length).toBe(2);
    expect(removedChunks.some((c) => c.value.includes('large ancient iron'))).toBe(true);
    expect(removedChunks.some((c) => c.value.includes('slowly'))).toBe(true);
  });

  it('handles word replacements as removal followed by addition', () => {
    const original = 'The night was dark and stormy.';
    const proposed = 'The night was suffocated by rain.';
    const chunks = computeWordDiff(original, proposed);

    const removed = chunks.filter((c) => c.type === 'removed').map((c) => c.value);
    const added = chunks.filter((c) => c.type === 'added').map((c) => c.value);

    expect(removed).toContain('dark');
    expect(removed).toContain('stormy');
    expect(added).toContain('suffocated');
    expect(added).toContain('rain');
  });

  it('preserves multi-line text and paragraph breaks', () => {
    const original = 'Paragraph 1\n\nParagraph 2';
    const proposed = 'Paragraph 1 revised\n\nParagraph 2';
    const chunks = computeWordDiff(original, proposed);

    const fullReconstructed = chunks
      .map((c) => (c.type === 'removed' ? '' : c.value))
      .join('');
    expect(fullReconstructed).toBe(proposed);
  });

  it('handles empty string edge cases without error', () => {
    expect(computeWordDiff('', '')).toEqual([]);
    expect(computeWordDiff('', 'New text')).toEqual([
      { type: 'added', value: 'New text' },
    ]);
    expect(computeWordDiff('Old text', '')).toEqual([
      { type: 'removed', value: 'Old text' },
    ]);
  });
});
