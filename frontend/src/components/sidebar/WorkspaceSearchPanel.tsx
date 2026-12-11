import React, { useEffect, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import { useWorkspaceStore, type WorkspaceFile } from '../../stores/useWorkspaceStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { extractCanonicalPlainText } from '../../features/formats/CanonicalDocument';
import { formatRegistry } from '../../features/formats/FormatRegistry';
import { extractDocxPlainText } from '../../features/formats/extractContextFileText';
import {
  getFileSystemAdapter,
  hasReadableFileTarget,
  resolveFileTarget,
} from '../../core/filesystem/fileSystemProvider';

interface SearchFileResult {
  file: WorkspaceFile;
  matches: Array<{ line: number; preview: string }>;
}

async function readSearchableText(file: WorkspaceFile): Promise<string> {
  const openTab = useWorkspaceStore.getState().openTabs.find((t) => t.path === file.path);
  if (openTab?.canonicalContent) {
    return extractCanonicalPlainText(openTab.canonicalContent);
  }
  if (!hasReadableFileTarget(file)) return '';

  const adapter = formatRegistry.getAdapterForExtension(file.name);
  const lower = file.name.toLowerCase();
  const isDocx = lower.endsWith('.docx');
  const isBinary = Boolean(adapter?.isBinary) || isDocx;
  const fsAdapter = getFileSystemAdapter(file);
  const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinary });

  if (isDocx) {
    return res.binaryContent && res.binaryContent.byteLength > 0
      ? await extractDocxPlainText(res.binaryContent, file.name)
      : '';
  }
  if (isBinary && adapter) {
    if (res.binaryContent && res.binaryContent.byteLength > 0) {
      return extractCanonicalPlainText(await adapter.import(res.binaryContent));
    }
    return '';
  }
  if ((lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')) && adapter) {
    return extractCanonicalPlainText(await adapter.import(res.content));
  }
  return res.content;
}

export const WorkspaceSearchPanel: React.FC = () => {
  const rootFolder = useWorkspaceStore((s) => s.rootFolder);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const revealPathInExplorer = useWorkspaceStore((s) => s.revealPathInExplorer);
  const searchDebounceMs = useSettingsStore((s) => s.general.searchDebounceMs);
  const searchMaxMatchesPerFile = useSettingsStore((s) => s.general.searchMaxMatchesPerFile);

  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchFileResult[]>([]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !rootFolder) {
      setResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);

    const timer = window.setTimeout(async () => {
      const tree = useWorkspaceStore.getState().getCompactWorkspaceTree();
      const files = tree
        .filter((item) => item.type === 'file')
        .map((item) => useWorkspaceStore.getState().findNodeByRelativePath(item.path))
        .filter((node): node is WorkspaceFile => Boolean(node && !('children' in node)));

      const needle = matchCase ? trimmed : trimmed.toLowerCase();
      const found: SearchFileResult[] = [];

      for (const file of files) {
        if (cancelled) return;
        try {
          const text = await readSearchableText(file);
          if (!text) continue;
          const lines = text.split(/\r?\n/);
          const matches: Array<{ line: number; preview: string }> = [];
          lines.forEach((lineText, idx) => {
            const hay = matchCase ? lineText : lineText.toLowerCase();
            if (hay.includes(needle)) {
              matches.push({
                line: idx + 1,
                preview: lineText.trim().slice(0, 120),
              });
            }
          });
          if (matches.length > 0) {
            found.push({ file, matches: matches.slice(0, searchMaxMatchesPerFile) });
          }
        } catch {
          // Skip unreadable files
        }
      }

      if (!cancelled) {
        setResults(found);
        setSearching(false);
      }
    }, searchDebounceMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, matchCase, rootFolder, searchDebounceMs, searchMaxMatchesPerFile]);

  const totalMatches = results.reduce((sum, r) => sum + r.matches.length, 0);

  return (
    <div data-testid="workspace-search-panel" className="flex-1 flex flex-col overflow-hidden p-2 gap-2">
      <div className="flex items-center gap-1 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-md px-2 py-1 focus-within:border-[var(--border-focus)]">
        <Search size={13} className="text-[var(--text-muted)] shrink-0" />
        <input
          type="text"
          autoFocus
          data-testid="workspace-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search in workspace..."
          aria-label="Search in workspace"
          className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setMatchCase((p) => !p)}
          title="Match Case"
          aria-pressed={matchCase}
          className={`px-1 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
            matchCase
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          Aa
        </button>
      </div>

      <div className="text-[11px] text-[var(--text-muted)] px-0.5">
        {searching
          ? 'Searching...'
          : query.trim()
            ? `${totalMatches} match${totalMatches === 1 ? '' : 'es'} in ${results.length} file${results.length === 1 ? '' : 's'}`
            : 'Type to search across all workspace files.'}
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
        {results.map((entry) => (
          <div key={entry.file.path} className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                revealPathInExplorer(entry.file.path);
                void openTab(entry.file);
              }}
              className="w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded hover:bg-[var(--accent-subtle)] text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <FileText size={12} className="text-[var(--accent-primary)] shrink-0" />
                <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                  {entry.file.name}
                </span>
              </span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[var(--bg-canvas)] text-[var(--text-muted)] shrink-0">
                {entry.matches.length}
              </span>
            </button>
            <div className="pl-4 space-y-0.5">
              {entry.matches.map((m, idx) => (
                <button
                  key={`${entry.file.path}-${m.line}-${idx}`}
                  type="button"
                  onClick={() => void openTab(entry.file)}
                  className="w-full text-left px-1.5 py-0.5 rounded hover:bg-[var(--accent-subtle)]/70 text-[11px] text-[var(--text-secondary)] truncate cursor-pointer block"
                  title={m.preview}
                >
                  <span className="font-mono text-[10px] text-[var(--text-muted)] mr-1.5">
                    :{m.line}
                  </span>
                  {m.preview}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
