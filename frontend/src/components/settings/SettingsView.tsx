import React, { useState } from 'react';
import { Palette, Cpu, ShieldCheck, Sun, Moon, BookOpen, Leaf, Check } from 'lucide-react';
import { useThemeStore, THEMES, type ThemeMode } from '../../stores/useThemeStore';
import { ProviderSettings } from '../ProviderSettings';
import { AIPermissionsSettings } from './AIPermissionsSettings';

const THEME_ICONS: Record<ThemeMode, React.ReactNode> = {
  light: <Sun size={18} className="text-amber-500" />,
  dark: <Moon size={18} className="text-sky-400" />,
  sepia: <BookOpen size={18} className="text-amber-700" />,
  sage: <Leaf size={18} className="text-emerald-600" />,
};

export const SettingsView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'appearance' | 'providers' | 'permissions'>('appearance');
  const { theme, setTheme } = useThemeStore();

  return (
    <div
      data-testid="settings-view"
      className="max-w-4xl mx-auto py-8 px-4 sm:px-6 w-full flex flex-col gap-6"
    >
      {/* Settings Header */}
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">Settings</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Customize your writing studio appearance and AI model configurations.
        </p>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-[var(--border-subtle)] gap-2">
        <button
          type="button"
          data-testid="settings-tab-appearance"
          onClick={() => setActiveTab('appearance')}
          className={`flex items-center gap-2 pb-2.5 px-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'appearance'
              ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Palette size={16} />
          <span>Appearance</span>
        </button>

        <button
          type="button"
          data-testid="settings-tab-providers"
          onClick={() => setActiveTab('providers')}
          className={`flex items-center gap-2 pb-2.5 px-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'providers'
              ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Cpu size={16} />
          <span>AI Providers</span>
        </button>

        <button
          type="button"
          data-testid="settings-tab-permissions"
          onClick={() => setActiveTab('permissions')}
          className={`flex items-center gap-2 pb-2.5 px-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'permissions'
              ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <ShieldCheck size={16} />
          <span>AI Permissions</span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'appearance' && (
        <div data-testid="appearance-settings-section" className="flex flex-col gap-6">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Theme Palette</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Select a color palette for application chrome, desk canvas, and paper sheet. Theme changes apply instantly and never alter saved manuscripts.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {(Object.keys(THEMES) as ThemeMode[]).map((key) => {
              const item = THEMES[key];
              const isSelected = theme === key;

              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`theme-card-${key}`}
                  onClick={() => setTheme(key)}
                  className={`flex flex-col text-left p-4 rounded-xl border-2 transition-all cursor-pointer relative bg-[var(--bg-surface)] ${
                    isSelected
                      ? 'border-[var(--accent-primary)] shadow-md ring-2 ring-[var(--accent-primary)]/20'
                      : 'border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/50 shadow-xs'
                  }`}
                >
                  {/* Swatch Preview Box */}
                  <div
                    className="w-full h-24 rounded-lg mb-3 p-2.5 flex items-center justify-center relative overflow-hidden border border-black/5"
                    style={{ backgroundColor: item.deskBg }}
                  >
                    {/* Simulated Paper Sheet */}
                    <div
                      className="w-32 h-16 rounded shadow-xs p-2 flex flex-col justify-between"
                      style={{ backgroundColor: item.paperBg }}
                    >
                      <div className="space-y-1">
                        <div
                          className="w-16 h-1.5 rounded-full"
                          style={{ backgroundColor: item.accentColor }}
                        />
                        <div
                          className="w-24 h-1 rounded-full opacity-60"
                          style={{ backgroundColor: item.textColor }}
                        />
                        <div
                          className="w-20 h-1 rounded-full opacity-40"
                          style={{ backgroundColor: item.textColor }}
                        />
                      </div>
                      <div className="flex justify-end">
                        <div
                          className="w-4 h-1 rounded-full"
                          style={{ backgroundColor: item.accentColor }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Card Title & Icon */}
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      {THEME_ICONS[key]}
                      <span className="font-semibold text-sm text-[var(--text-primary)]">
                        {item.name}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-2 py-0.5 rounded-full">
                        <Check size={12} /> Active
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] font-medium mb-1">
                    {item.subtitle}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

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
    </div>
  );
};
