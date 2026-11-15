import { describe, it, expect } from 'vitest';
import {
  computeProposalHunks,
  assembleAcceptedHunks,
} from '../hunkDiff';

describe('Multi-Hunk Diff Engine (hunkDiff)', () => {
  it('splits multi-paragraph original and proposed text into individual hunks', () => {
    const original = 'Paragraph one original.\n\nParagraph two stays same.\n\nParagraph three original.';
    const proposed = 'Paragraph one revised.\n\nParagraph two stays same.\n\nParagraph three revised.';

    const hunks = computeProposalHunks(original, proposed);

    expect(hunks).toHaveLength(3);
    expect(hunks[0].isChanged).toBe(true);
    expect(hunks[0].accepted).toBe(true);
    expect(hunks[1].isChanged).toBe(false);
    expect(hunks[2].isChanged).toBe(true);
  });

  it('assembles final text honoring per-hunk accept/reject toggles', () => {
    const original = 'First para old.\n\nSecond para old.\n\nThird para old.';
    const proposed = 'First para new.\n\nSecond para new.\n\nThird para new.';

    const hunks = computeProposalHunks(original, proposed);
    // Reject the middle paragraph hunk (#1), accept #0 and #2
    hunks[1].accepted = false;

    const assembled = assembleAcceptedHunks(hunks);
    expect(assembled).toBe('First para new.\n\nSecond para old.\n\nThird para new.');
  });

  it('handles added trailing paragraphs when proposed has more blocks than original', () => {
    const original = 'Opening scene.';
    const proposed = 'Opening scene.\n\nNewly added atmospheric paragraph.';

    const hunks = computeProposalHunks(original, proposed);
    expect(hunks).toHaveLength(2);
    expect(hunks[1].originalText).toBe('');
    expect(hunks[1].proposedText).toBe('Newly added atmospheric paragraph.');

    // If the added paragraph is rejected, only the opening scene remains
    hunks[1].accepted = false;
    expect(assembleAcceptedHunks(hunks)).toBe('Opening scene.');
  });
});
