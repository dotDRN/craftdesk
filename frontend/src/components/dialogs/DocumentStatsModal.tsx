import React, { useMemo, useEffect } from 'react';
import { BarChart2, X } from 'lucide-react';
import { useSettingsStore } from '../../stores/useSettingsStore';
import {
  extractCanonicalProseText,
  type CanonicalDocument,
  type CanonicalNode,
} from '../../features/formats/CanonicalDocument';

export interface DocumentStatsModalProps {
  isOpen: boolean;
  fileName: string;
  canonicalContent?: CanonicalDocument;
  onClose: () => void;
}

export interface DocumentStats {
  words: number;
  charsWithSpaces: number;
  charsNoSpaces: number;
  sentences: number;
  paragraphs: number;
  headings: number;
  tables: number;
  checklists: number;
  bookmarks: number;
  footnotes: number;
  readingTimeMin: number;
  speakingTimeMin: number;
}

export function computeDocumentStats(
  doc?: CanonicalDocument | null,
  readingSpeedWpm = 200,
  speakingSpeedWpm = 130,
): DocumentStats {
  if (!doc || !Array.isArray(doc.children)) {
    return {
      words: 0,
      charsWithSpaces: 0,
      charsNoSpaces: 0,
      sentences: 0,
      paragraphs: 0,
      headings: 0,
      tables: 0,
      checklists: 0,
      bookmarks: 0,
      footnotes: 0,
      readingTimeMin: 0,
      speakingTimeMin: 0,
    };
  }

  const prose = extractCanonicalProseText(doc);
  const charsWithSpaces = prose.length;
  const charsNoSpaces = prose.replace(/\s+/g, '').length;
  const words = prose.trim() ? prose.trim().split(/\s+/).filter(Boolean).length : 0;
  const sentences = prose.trim()
    ? prose.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 0).length
    : 0;

  let paragraphs = 0;
  let headings = 0;
  let tables = 0;
  let checklists = 0;
  let bookmarks = 0;
  let footnotes = 0;

  const walk = (nodes: CanonicalNode[]) => {
    for (const n of nodes) {
      if (n.type === 'paragraph') paragraphs++;
      else if (n.type === 'heading') headings++;
      else if (n.type === 'table') tables++;
      else if (n.type === 'list' && n.listType === 'check') checklists++;
      else if (n.type === 'bookmark') bookmarks++;
      else if (n.type === 'footnote_ref') footnotes++;
      if ('children' in n && Array.isArray(n.children)) {
        walk(n.children);
      }
    }
  };
  walk(doc.children);

  return {
    words,
    charsWithSpaces,
    charsNoSpaces,
    sentences,
    paragraphs,
    headings,
    tables,
    checklists,
    bookmarks,
    footnotes,
    readingTimeMin:
      words === 0 ? 0 : Math.max(1, Math.round(words / Math.max(1, readingSpeedWpm))),
    speakingTimeMin:
      words === 0 ? 0 : Math.max(1, Math.round(words / Math.max(1, speakingSpeedWpm))),
  };
}

export const DocumentStatsModal: React.FC<DocumentStatsModalProps> = ({
  isOpen,
  fileName,
  canonicalContent,
  onClose,
}) => {
  const readingSpeedWpm = useSettingsStore((s) => s.editor.readingSpeedWpm);
  const speakingSpeedWpm = useSettingsStore((s) => s.editor.speakingSpeedWpm);
  const stats = useMemo(
    () => computeDocumentStats(canonicalContent, readingSpeedWpm, speakingSpeedWpm),
    [canonicalContent, readingSpeedWpm, speakingSpeedWpm],
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const rows: Array<[string, string | number]> = [
    ['Words', stats.words.toLocaleString()],
    ['Characters (with spaces)', stats.charsWithSpaces.toLocaleString()],
    ['Characters (no spaces)', stats.charsNoSpaces.toLocaleString()],
    ['Sentences', stats.sentences.toLocaleString()],
    ['Paragraphs', stats.paragraphs.toLocaleString()],
    ['Headings', stats.headings.toLocaleString()],
    ['Tables', stats.tables.toLocaleString()],
    ['Checklists', stats.checklists.toLocaleString()],
    ['Bookmarks', stats.bookmarks.toLocaleString()],
    ['Footnotes', stats.footnotes.toLocaleString()],
    ['Reading Time (~200 wpm)', stats.readingTimeMin === 0 ? '< 1 min' : `~${stats.readingTimeMin} min`],
    ['Speaking Time (~130 wpm)', stats.speakingTimeMin === 0 ? '< 1 min' : `~${stats.speakingTimeMin} min`],
  ];

  return (
    <div
      data-testid="document-stats-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 no-print"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-testid="document-stats-modal"
        className="w-full max-w-md rounded-lg bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 shadow-2xl border border-[var(--border-subtle)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <BarChart2 size={17} className="text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold truncate">
              Document Statistics — {fileName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close statistics modal"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] text-xs">
          {rows.map(([label, val]) => (
            <div key={label} className="py-1.5 flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">{label}</span>
              <span className="font-mono font-semibold text-[var(--text-primary)]">{val}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md text-xs font-medium bg-[var(--accent-primary)] text-white hover:opacity-90 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
