export interface ProposalHunk {
  id: string;
  index: number;
  originalText: string;
  proposedText: string;
  isChanged: boolean;
  accepted: boolean;
}

/**
 * Splits multi-paragraph original and proposed text into aligned paragraph hunks.
 * Allows writers to selectively accept or reject individual paragraph changes.
 */
export function computeProposalHunks(
  original: string,
  proposed: string,
): ProposalHunk[] {
  const splitParagraphs = (text: string): string[] => {
    const normalized = text.replace(/\r\n/g, '\n').trim();
    if (!normalized) return [];
    return normalized.split(/\n{2,}/);
  };

  const origParas = splitParagraphs(original);
  const propParas = splitParagraphs(proposed);

  const maxLen = Math.max(origParas.length, propParas.length);
  if (maxLen === 0) {
    return [];
  }

  const hunks: ProposalHunk[] = [];
  for (let i = 0; i < maxLen; i++) {
    const origP = i < origParas.length ? origParas[i] : '';
    const propP = i < propParas.length ? propParas[i] : '';
    const isChanged = origP.trim() !== propP.trim();

    hunks.push({
      id: `hunk-${i}`,
      index: i,
      originalText: origP,
      proposedText: propP,
      isChanged,
      accepted: true,
    });
  }

  return hunks;
}

/**
 * Reconstructs the final text from a list of hunks based on each hunk's `accepted` toggle.
 * Accepted hunks use `proposedText`; rejected hunks preserve `originalText`.
 */
export function assembleAcceptedHunks(hunks: ProposalHunk[]): string {
  const blocks: string[] = [];
  for (const hunk of hunks) {
    const chosen = hunk.accepted ? hunk.proposedText : hunk.originalText;
    if (chosen !== '') {
      blocks.push(chosen);
    }
  }
  return blocks.join('\n\n');
}
