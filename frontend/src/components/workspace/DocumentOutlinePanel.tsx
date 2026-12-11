import React, { useMemo, useState } from 'react';
import { Bookmark, Copy, Check, Hash, ListTree } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { extractNodeText, type CanonicalNode, type ElementNode } from '../../features/formats/CanonicalDocument';
import { slugifyHeading } from '../editor/LinkPopover';

interface OutlineHeading {
  index: number;
  level: number;
  text: string;
  slug: string;
}

interface OutlineBookmark {
  id: string;
  label: string;
}

function collectOutlineAndBookmarks(blocks: ElementNode[]): {
  headings: OutlineHeading[];
  bookmarks: OutlineBookmark[];
} {
  const headings: OutlineHeading[] = [];
  const bookmarks: OutlineBookmark[] = [];
  const seenBm = new Set<string>();

  const scanInline = (nodes: CanonicalNode[]) => {
    for (const n of nodes) {
      if (n.type === 'bookmark') {
        if (!seenBm.has(n.id)) {
          seenBm.add(n.id);
          bookmarks.push({ id: n.id, label: n.label || n.id });
        }
      } else if ('children' in n && Array.isArray(n.children)) {
        scanInline(n.children);
      }
    }
  };

  blocks.forEach((blk, idx) => {
    if (blk.type === 'heading') {
      const text = extractNodeText(blk).trim();
      if (text) {
        headings.push({
          index: idx,
          level: Math.min(6, Math.max(1, blk.level || 1)),
          text,
          slug: slugifyHeading(text),
        });
      }
    }
    if (blk.children) scanInline(blk.children);
  });

  return { headings, bookmarks };
}

export const DocumentOutlinePanel: React.FC = () => {
  const { openTabs, activeTabPath } = useWorkspaceStore();
  const activeTab = openTabs.find((t) => t.path === activeTabPath);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const { headings, bookmarks } = useMemo(() => {
    if (!activeTab?.canonicalContent?.children) {
      return { headings: [], bookmarks: [] };
    }
    return collectOutlineAndBookmarks(activeTab.canonicalContent.children);
  }, [activeTab?.canonicalContent]);

  const scrollToHeading = (heading: OutlineHeading) => {
    const editable = document.querySelector('[data-testid="lexical-content-editable"]');
    if (!editable) return;
    const domHeadings = Array.from(editable.querySelectorAll('h1, h2, h3, h4, h5, h6'));
    const match = domHeadings.find(
      (el) => slugifyHeading(el.textContent || '') === heading.slug || el.textContent?.trim() === heading.text,
    );
    if (match && typeof (match as HTMLElement).scrollIntoView === 'function') {
      (match as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const scrollToBookmark = (bmId: string) => {
    const editable = document.querySelector('[data-testid="lexical-content-editable"]');
    if (!editable) return;
    const el =
      editable.querySelector(`[data-testid="bookmark-node-${bmId}"]`) ||
      editable.querySelector(`[id="${bmId}"]`);
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleCopyBookmarkLink = async (bmId: string) => {
    try {
      await navigator.clipboard?.writeText(`#${bmId}`);
    } catch {
      // Ignore in restricted environments
    }
    setCopiedId(bmId);
    setTimeout(() => setCopiedId(null), 1200);
  };

  if (!activeTab) {
    return (
      <div
        data-testid="document-outline-panel"
        className="flex-1 p-4 text-xs text-[var(--text-muted)] text-center flex flex-col items-center justify-center"
      >
        <ListTree size={24} className="mb-2 opacity-50" />
        <p>Open a document to view its outline and bookmarks.</p>
      </div>
    );
  }

  return (
    <div
      data-testid="document-outline-panel"
      className="flex-1 overflow-y-auto p-2.5 space-y-4 text-xs"
    >
      {/* Headings Outline */}
      <div>
        <div className="px-1.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
          <ListTree size={12} />
          <span>Headings ({headings.length})</span>
        </div>
        {headings.length === 0 ? (
          <p className="px-2 py-1 text-[11px] italic text-[var(--text-muted)]">
            No headings yet. Use H1–H6 to build an outline.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {headings.map((h) => (
              <li key={`${h.index}-${h.slug}`}>
                <button
                  type="button"
                  onClick={() => scrollToHeading(h)}
                  style={{ paddingLeft: `${8 + (h.level - 1) * 10}px` }}
                  className="w-full text-left pr-2 py-1 rounded hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] flex items-center gap-1.5 truncate cursor-pointer transition-colors"
                  title={h.text}
                >
                  <Hash size={10} className="text-[var(--text-muted)] shrink-0" />
                  <span className="truncate">{h.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Bookmarks Navigator */}
      <div>
        <div className="px-1.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
          <Bookmark size={12} />
          <span>Bookmarks ({bookmarks.length})</span>
        </div>
        {bookmarks.length === 0 ? (
          <p className="px-2 py-1 text-[11px] italic text-[var(--text-muted)]">
            No bookmarks yet. Insert one from + Insert or /.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {bookmarks.map((bm) => (
              <li
                key={bm.id}
                className="group flex items-center justify-between rounded hover:bg-[var(--accent-subtle)] px-2 py-1 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => scrollToBookmark(bm.id)}
                  className="flex-1 text-left flex items-center gap-1.5 min-w-0 text-[var(--text-primary)] hover:text-[var(--accent-text)] cursor-pointer"
                  title={`Jump to #${bm.id}`}
                >
                  <Bookmark size={11} className="text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate">{bm.label}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyBookmarkLink(bm.id)}
                  title="Copy #link"
                  aria-label={`Copy link to ${bm.label}`}
                  className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-primary)] cursor-pointer shrink-0"
                >
                  {copiedId === bm.id ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
