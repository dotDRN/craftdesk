import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getRoot, $isElementNode, $isTextNode, type LexicalNode, type TextNode } from 'lexical';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';

export interface FindReplaceBarProps {
  isOpen: boolean;
  showReplaceInitial?: boolean;
  onClose: () => void;
}

interface TextMatchRef {
  nodeKey: string;
  start: number;
  end: number;
}

function collectAllTextNodes(node: LexicalNode): TextNode[] {
  if ($isTextNode(node)) return [node];
  if ($isElementNode(node)) {
    const out: TextNode[] = [];
    for (const c of node.getChildren()) {
      out.push(...collectAllTextNodes(c));
    }
    return out;
  }
  return [];
}

function buildSearchRegex(query: string, matchCase: boolean, wholeWord: boolean): RegExp | null {
  if (!query) return null;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = wholeWord ? `\\b${escaped}\\b` : escaped;
  return new RegExp(pattern, `g${matchCase ? '' : 'i'}`);
}

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  isOpen,
  showReplaceInitial = false,
  onClose,
}) => {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(showReplaceInitial);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [matches, setMatches] = useState<TextMatchRef[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShowReplace(showReplaceInitial);
  }, [showReplaceInitial]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen]);

  const computeMatches = useCallback(() => {
    if (!isOpen || !query) {
      setMatches([]);
      setActiveIndex(0);
      return;
    }
    const regex = buildSearchRegex(query, matchCase, wholeWord);
    if (!regex) {
      setMatches([]);
      return;
    }
    const found: TextMatchRef[] = [];
    editor.getEditorState().read(() => {
      const textNodes = collectAllTextNodes($getRoot());
      for (const tn of textNodes) {
        const text = tn.getTextContent();
        regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(text)) !== null) {
          if (m[0].length === 0) break;
          found.push({
            nodeKey: tn.getKey(),
            start: m.index,
            end: m.index + m[0].length,
          });
        }
      }
    });
    setMatches(found);
    setActiveIndex((prev) => (found.length === 0 ? 0 : Math.min(prev, found.length - 1)));
  }, [editor, isOpen, query, matchCase, wholeWord]);

  useEffect(() => {
    computeMatches();
    return editor.registerUpdateListener(() => {
      computeMatches();
    });
  }, [editor, computeMatches]);

  const highlightMatchAt = useCallback(
    (idx: number) => {
      const match = matches[idx];
      if (!match) return;
      const domEl = editor.getElementByKey(match.nodeKey);
      if (domEl && typeof domEl.scrollIntoView === 'function') {
        domEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      editor.update(() => {
        const textNodes = collectAllTextNodes($getRoot());
        const target = textNodes.find((tn) => tn.getKey() === match.nodeKey);
        if (target) {
          target.select(match.start, match.end);
        }
      });
    },
    [editor, matches],
  );

  const handleNext = () => {
    if (matches.length === 0) return;
    const next = (activeIndex + 1) % matches.length;
    setActiveIndex(next);
    highlightMatchAt(next);
  };

  const handlePrev = () => {
    if (matches.length === 0) return;
    const prev = (activeIndex - 1 + matches.length) % matches.length;
    setActiveIndex(prev);
    highlightMatchAt(prev);
  };

  const handleReplaceCurrent = () => {
    if (matches.length === 0 || !query) return;
    const targetMatch = matches[activeIndex];
    if (!targetMatch) return;
    editor.update(() => {
      const textNodes = collectAllTextNodes($getRoot());
      const tn = textNodes.find((n) => n.getKey() === targetMatch.nodeKey);
      if (!tn) return;
      const txt = tn.getTextContent();
      const nextTxt =
        txt.slice(0, targetMatch.start) + replacement + txt.slice(targetMatch.end);
      tn.setTextContent(nextTxt);
    });
  };

  const handleReplaceAll = () => {
    if (matches.length === 0 || !query) return;
    const regex = buildSearchRegex(query, matchCase, wholeWord);
    if (!regex) return;
    editor.update(() => {
      const textNodes = collectAllTextNodes($getRoot());
      for (const tn of textNodes) {
        const txt = tn.getTextContent();
        regex.lastIndex = 0;
        if (regex.test(txt)) {
          regex.lastIndex = 0;
          tn.setTextContent(txt.replace(regex, replacement));
        }
      }
    });
  };

  if (!isOpen) return null;

  return (
    <div
      data-testid="find-replace-bar"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className="absolute top-12 right-4 z-40 w-80 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-2.5 text-xs text-[var(--text-primary)] space-y-2 no-print"
    >
      <div className="flex items-center gap-1">
        <input
          ref={inputRef}
          type="text"
          data-testid="find-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) handlePrev();
              else handleNext();
            }
          }}
          placeholder="Find in document..."
          className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs focus:outline-none focus:border-[var(--border-focus)]"
        />
        <span
          data-testid="find-match-count"
          className="text-[10px] font-mono text-[var(--text-muted)] px-1 shrink-0"
        >
          {matches.length > 0 ? `${activeIndex + 1}/${matches.length}` : '0/0'}
        </span>
        <button
          type="button"
          onClick={handlePrev}
          disabled={matches.length === 0}
          aria-label="Previous match"
          className="p-1 rounded hover:bg-[var(--accent-subtle)] disabled:opacity-40 cursor-pointer"
        >
          <ChevronUp size={13} />
        </button>
        <button
          type="button"
          onClick={handleNext}
          disabled={matches.length === 0}
          aria-label="Next match"
          className="p-1 rounded hover:bg-[var(--accent-subtle)] disabled:opacity-40 cursor-pointer"
        >
          <ChevronDown size={13} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close find bar"
          className="p-1 rounded hover:bg-[var(--accent-subtle)] text-[var(--text-muted)] cursor-pointer"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="find-match-case-btn"
            onClick={() => setMatchCase((p) => !p)}
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
              matchCase
                ? 'bg-[var(--accent-subtle)] border-[var(--accent-primary)] text-[var(--accent-text)] font-semibold'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
            title="Match case"
          >
            Aa
          </button>
          <button
            type="button"
            data-testid="find-whole-word-btn"
            onClick={() => setWholeWord((p) => !p)}
            className={`px-1.5 py-0.5 rounded border text-[10px] font-mono cursor-pointer ${
              wholeWord
                ? 'bg-[var(--accent-subtle)] border-[var(--accent-primary)] text-[var(--accent-text)] font-semibold'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
            title="Whole word"
          >
            W
          </button>
        </div>

        <button
          type="button"
          data-testid="toggle-replace-row-btn"
          onClick={() => setShowReplace((p) => !p)}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
        >
          <Replace size={11} />
          <span>{showReplace ? 'Hide Replace' : 'Replace'}</span>
        </button>
      </div>

      {showReplace && (
        <div className="flex items-center gap-1 pt-1 border-t border-[var(--border-subtle)]">
          <input
            type="text"
            data-testid="replace-input"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder="Replace with..."
            className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs focus:outline-none focus:border-[var(--border-focus)]"
          />
          <button
            type="button"
            data-testid="replace-one-btn"
            onClick={handleReplaceCurrent}
            disabled={matches.length === 0}
            className="px-2 py-1 rounded border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] disabled:opacity-40 cursor-pointer"
          >
            Replace
          </button>
          <button
            type="button"
            data-testid="replace-all-btn"
            onClick={handleReplaceAll}
            disabled={matches.length === 0}
            className="px-2 py-1 rounded bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
          >
            All
          </button>
        </div>
      )}
    </div>
  );
};
