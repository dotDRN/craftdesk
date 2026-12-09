import React, { useState, useEffect } from 'react';
import { ExternalLink, Link2, Trash2, Check, X, Bookmark, Hash } from 'lucide-react';

export interface AnchorTargetOption {
  id: string;
  label: string;
  kind: 'heading' | 'bookmark';
}

export interface LinkPopoverProps {
  initialUrl: string;
  initialText: string;
  hasExistingLink: boolean;
  anchors?: AnchorTargetOption[];
  onApply: (url: string, text?: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section';
}

export const LinkPopover: React.FC<LinkPopoverProps> = ({
  initialUrl,
  initialText,
  hasExistingLink,
  anchors = [],
  onApply,
  onRemove,
  onClose,
}) => {
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState(initialText);

  useEffect(() => {
    setUrl(initialUrl);
    setText(initialText);
  }, [initialUrl, initialText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      onRemove();
      return;
    }
    onApply(trimmed, text.trim() || undefined);
  };

  const canOpenExternal =
    url.trim().startsWith('http://') || url.trim().startsWith('https://');

  return (
    <div
      role="menu"
      data-testid="link-popover"
      className="absolute right-0 sm:left-0 top-full mt-1 w-80 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-2xl p-3 z-50 text-xs text-[var(--text-primary)]"
      onClick={(e) => e.stopPropagation()}
    >
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex items-center justify-between pb-1 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-1.5 font-semibold text-[11px] text-[var(--text-secondary)]">
            <Link2 size={13} className="text-[var(--accent-primary)]" />
            <span>{hasExistingLink ? 'Edit Link' : 'Insert Link'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close link popover"
            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            <X size={13} />
          </button>
        </div>

        {!initialText && !hasExistingLink && (
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Display Text
            </label>
            <input
              type="text"
              data-testid="link-text-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Link text (optional)"
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>
        )}

        <div>
          <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
            URL or #Bookmark
          </label>
          <input
            autoFocus
            type="text"
            data-testid="link-url-input"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com or #section-slug"
            className="w-full px-2.5 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-xs focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>

        {anchors.length > 0 && (
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
              Jump to Heading or Bookmark
            </div>
            <div className="max-h-28 overflow-y-auto border border-[var(--border-subtle)] rounded bg-[var(--bg-canvas)] divide-y divide-[var(--border-subtle)]">
              {anchors.map((anchor) => (
                <button
                  key={`${anchor.kind}-${anchor.id}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setUrl(`#${anchor.id}`);
                    if (!text) setText(anchor.label);
                  }}
                  className="w-full text-left px-2 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center gap-1.5 truncate cursor-pointer"
                >
                  {anchor.kind === 'bookmark' ? (
                    <Bookmark size={11} className="text-[var(--accent-primary)] shrink-0" />
                  ) : (
                    <Hash size={11} className="text-[var(--text-muted)] shrink-0" />
                  )}
                  <span className="truncate">{anchor.label}</span>
                  <span className="ml-auto text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                    #{anchor.id}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-1">
            {hasExistingLink && (
              <button
                type="button"
                data-testid="link-remove-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onRemove}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[var(--status-error)] hover:bg-red-500/10 cursor-pointer"
                title="Remove link"
              >
                <Trash2 size={12} />
                <span>Unlink</span>
              </button>
            )}
            {canOpenExternal && (
              <a
                href={url.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)]"
                title="Open URL in new tab"
              >
                <ExternalLink size={12} />
                <span>Open</span>
              </a>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="link-apply-btn"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] text-white hover:opacity-90 font-medium cursor-pointer"
            >
              <Check size={12} />
              <span>Apply</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
