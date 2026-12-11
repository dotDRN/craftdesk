import React, { useMemo, useState } from 'react';
import {
  Palette,
  Cpu,
  ShieldCheck,
  Sliders,
  Type,
  FileText,
  FolderCog,
  Brain,
  ServerCog,
  Database,
  ArchiveRestore,
  Search,
  X,
} from 'lucide-react';
import { useUIStore, type SettingsTabMode } from '../../stores/useUIStore';
import { ProviderSettings } from '../ProviderSettings';
import { AIPermissionsSettings } from './AIPermissionsSettings';
import { GeneralSettingsSection } from './sections/GeneralSettingsSection';
import { AppearanceSettingsSection } from './sections/AppearanceSettingsSection';
import { EditorSettingsSection } from './sections/EditorSettingsSection';
import { LayoutSettingsSection } from './sections/LayoutSettingsSection';
import { FilesAndTrashSettingsSection } from './sections/FilesAndTrashSettingsSection';
import { AIContextSettingsSection } from './sections/AIContextSettingsSection';
import { EngineSettingsSection } from './sections/EngineSettingsSection';
import { DataStorageSettingsSection } from './sections/DataStorageSettingsSection';
import { BackupResetSettingsSection } from './sections/BackupResetSettingsSection';

interface NavCategoryItem {
  id: SettingsTabMode;
  label: string;
  group: 'Workspace' | 'Intelligence' | 'System';
  icon: React.ReactNode;
  keywords: string;
}

const SETTINGS_NAV_ITEMS: NavCategoryItem[] = [
  {
    id: 'general',
    label: 'General',
    group: 'Workspace',
    icon: <Sliders size={15} />,
    keywords: 'recent projects toast notification duration search debounce matches',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    group: 'Workspace',
    icon: <Palette size={15} />,
    keywords: 'theme palette dark light sepia sage ui scale zoom font size density menu status bar reduced motion headers footers',
  },
  {
    id: 'editor',
    label: 'Editor & Writing',
    group: 'Workspace',
    icon: <Type size={15} />,
    keywords: 'font family size line spacing continuous width spellcheck zoom wpm reading speaking speed',
  },
  {
    id: 'layout',
    label: 'Page Layout',
    group: 'Workspace',
    icon: <FileText size={15} />,
    keywords: 'paginated continuous paper a4 letter margins top bottom left right page gap orphan heading',
  },
  {
    id: 'files',
    label: 'Files & Trash',
    group: 'Workspace',
    icon: <FolderCog size={15} />,
    keywords: 'trash retention timer days purge restore autosave draft delay extension export starter file sort drag ignored folders',
  },
  {
    id: 'ai',
    label: 'AI & Context',
    group: 'Intelligence',
    icon: <Brain size={15} />,
    keywords: 'context token budget upload size words active excerpt read_file top_k',
  },
  {
    id: 'providers',
    label: 'AI Providers',
    group: 'Intelligence',
    icon: <Cpu size={15} />,
    keywords: 'ollama openai anthropic gemini model api key quota routing fallback',
  },
  {
    id: 'permissions',
    label: 'AI Permissions',
    group: 'Intelligence',
    icon: <ShieldCheck size={15} />,
    keywords: 'authority preset turbo review delete autonomous steps highlights permissions',
  },
  {
    id: 'engine',
    label: 'Engine & Retrieval',
    group: 'Intelligence',
    icon: <ServerCog size={15} />,
    keywords: 'backend runtime chunk target max tokens context window web search safety margin timeout temperature cross thread memory',
  },
  {
    id: 'storage',
    label: 'Data & Storage',
    group: 'System',
    icon: <Database size={15} />,
    keywords: 'storage data cache wipe vacuum sqlite appdata memories pins conversations index embeddings drafts context health',
  },
  {
    id: 'backup',
    label: 'Backup & Reset',
    group: 'System',
    icon: <ArchiveRestore size={15} />,
    keywords: 'export import json factory reset settings backup',
  },
];

const GROUPS: Array<NavCategoryItem['group']> = ['Workspace', 'Intelligence', 'System'];

export const SettingsView: React.FC = () => {
  const activeTab = useUIStore((s) => s.settingsTab);
  const setActiveTab = useUIStore((s) => s.setSettingsTab);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return SETTINGS_NAV_ITEMS;
    return SETTINGS_NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  return (
    <div
      data-testid="settings-view"
      className="h-full w-full flex flex-col md:flex-row bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden"
    >
      {/* Left Navigation Sidebar */}
      <aside
        data-testid="settings-sidebar"
        className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col max-h-64 md:max-h-none"
      >
        <div className="p-4 border-b border-[var(--border-subtle)]">
          <h1 className="text-lg font-bold text-[var(--text-primary)]">Settings</h1>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Global preferences & engine defaults
          </p>

          <div className="mt-3 relative flex items-center">
            <Search size={13} className="absolute left-2.5 text-[var(--text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter settings…"
              aria-label="Filter settings"
              data-testid="settings-search-input"
              className="w-full h-8 pl-8 pr-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear settings filter"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <nav
          aria-label="Settings Categories"
          className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-4"
        >
          {filteredItems.length === 0 ? (
            <div className="px-3 py-4 text-xs text-[var(--text-muted)] text-center">
              No settings match &ldquo;{searchQuery}&rdquo;
            </div>
          ) : (
            GROUPS.map((groupName) => {
              const items = filteredItems.filter((i) => i.group === groupName);
              if (items.length === 0) return null;
              return (
                <div key={groupName} className="flex flex-col gap-0.5">
                  <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {groupName}
                  </div>
                  {items.map((item) => {
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`settings-tab-${item.id}`}
                        onClick={() => setActiveTab(item.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
                        }`}
                      >
                        <span
                          className={
                            isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                          }
                        >
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </nav>
      </aside>

      {/* Right Scrollable Content Pane */}
      <section className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="max-w-3xl mx-auto">
          {activeTab === 'general' && <GeneralSettingsSection />}
          {activeTab === 'appearance' && <AppearanceSettingsSection />}
          {activeTab === 'editor' && <EditorSettingsSection />}
          {activeTab === 'layout' && <LayoutSettingsSection />}
          {activeTab === 'files' && <FilesAndTrashSettingsSection />}
          {activeTab === 'ai' && <AIContextSettingsSection />}
          {activeTab === 'providers' && (
            <div data-testid="providers-settings-section">
              <ProviderSettings />
            </div>
          )}
          {activeTab === 'permissions' && (
            <div data-testid="permissions-settings-section">
              <AIPermissionsSettings />
            </div>
          )}
          {activeTab === 'engine' && <EngineSettingsSection />}
          {activeTab === 'storage' && <DataStorageSettingsSection />}
          {activeTab === 'backup' && <BackupResetSettingsSection />}
        </div>
      </section>
    </div>
  );
};
