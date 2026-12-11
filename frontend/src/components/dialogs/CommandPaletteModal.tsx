import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, FileText, Search } from 'lucide-react';
import { useWorkspaceStore, type WorkspaceFile } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  run: () => void | Promise<void>;
}

export interface CommandPaletteModalProps {
  isOpen: boolean;
  initialMode: 'commands' | 'files';
  commands: PaletteCommand[];
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  initialMode,
  commands,
  onClose,
}) => {
  const getCompactWorkspaceTree = useWorkspaceStore((s) => s.getCompactWorkspaceTree);
  const findNodeByRelativePath = useWorkspaceStore((s) => s.findNodeByRelativePath);
  const openTab = useWorkspaceStore((s) => s.openTab);
  const revealPathInExplorer = useWorkspaceStore((s) => s.revealPathInExplorer);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const setActiveDestination = useUIStore((s) => s.setActiveDestination);

  const [rawInput, setRawInput] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRawInput(initialMode === 'commands' ? '>' : '');
    setSelectedIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [isOpen, initialMode]);

  const isCommandMode = rawInput.startsWith('>');
  const query = (isCommandMode ? rawInput.slice(1) : rawInput).trim().toLowerCase();

  const fileItems = useMemo(() => {
    if (!isOpen || isCommandMode) return [];
    const files = getCompactWorkspaceTree().filter((i) => i.type === 'file');
    const filtered = query
      ? files.filter((f) => f.path.toLowerCase().includes(query))
      : files;
    return filtered.slice(0, 40);
  }, [isOpen, isCommandMode, query, getCompactWorkspaceTree]);

  const commandItems = useMemo(() => {
    if (!isOpen || !isCommandMode) return [];
    const filtered = query
      ? commands.filter(
          (c) =>
            c.label.toLowerCase().includes(query) ||
            c.category.toLowerCase().includes(query),
        )
      : commands;
    return filtered.slice(0, 50);
  }, [isOpen, isCommandMode, query, commands]);

  const count = isCommandMode ? commandItems.length : fileItems.length;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, isCommandMode]);

  if (!isOpen) return null;

  const executeSelected = (idx = selectedIndex) => {
    if (isCommandMode) {
      const cmd = commandItems[idx];
      if (!cmd) return;
      onClose();
      void cmd.run();
      return;
    }

    const fileEntry = fileItems[idx];
    if (!fileEntry) return;
    const node = findNodeByRelativePath(fileEntry.path);
    if (node && !('children' in node)) {
      onClose();
      setActiveDestination('workspace');
      revealPathInExplorer(fileEntry.path);
      void openTab(node as WorkspaceFile);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (count > 0) setSelectedIndex((prev) => (prev + 1) % count);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (count > 0) setSelectedIndex((prev) => (prev - 1 + count) % count);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSelected();
    }
  };

  return (
    <div
      data-testid="command-palette-backdrop"
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-[var(--bg-overlay)] backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette and Quick Open"
        data-testid="command-palette-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-lg rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl border border-[var(--border-subtle)] overflow-hidden"
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
          {isCommandMode ? (
            <Command size={15} className="text-[var(--accent-primary)] shrink-0" />
          ) : (
            <Search size={15} className="text-[var(--accent-primary)] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            data-testid="command-palette-input"
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Type file name to open, or '>' for commands..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <span className="text-[10px] font-mono text-[var(--text-muted)] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            {isCommandMode ? 'Commands' : 'Files'}
          </span>
        </div>

        <div className="max-h-80 overflow-y-auto py-1">
          {count === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
              {isCommandMode ? 'No matching commands.' : 'No matching files in workspace.'}
            </div>
          ) : isCommandMode ? (
            commandItems.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                data-testid={`palette-command-${cmd.id}`}
                onClick={() => executeSelected(idx)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                  idx === selectedIndex
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                    : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] w-14 shrink-0">
                    {cmd.category}
                  </span>
                  <span className="truncate">{cmd.label}</span>
                </span>
                {cmd.shortcut && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                    {cmd.shortcut}
                  </span>
                )}
              </button>
            ))
          ) : (
            fileItems.map((item, idx) => {
              const name = item.path.split('/').pop() || item.path;
              const isActive = activeTabPath === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  data-testid={`palette-file-${item.path}`}
                  onClick={() => executeSelected(idx)}
                  className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                    idx === selectedIndex
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                      : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FileText size={13} className="text-[var(--text-muted)] shrink-0" />
                    <span className="truncate font-medium">{name}</span>
                    {item.path !== name && (
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        {item.path}
                      </span>
                    )}
                  </span>
                  {isActive && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] text-[var(--accent-primary)] shrink-0">
                      Open
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
