import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeMode = 'light' | 'dark' | 'sepia' | 'sage';

export interface ThemeInfo {
  id: ThemeMode;
  name: string;
  subtitle: string;
  description: string;
  deskBg: string;
  paperBg: string;
  textColor: string;
  accentColor: string;
}

export const THEMES: Record<ThemeMode, ThemeInfo> = {
  light: {
    id: 'light',
    name: 'Studio Light',
    subtitle: 'Google Docs inspired',
    description: 'Clean, high-clarity writing surface designed for daytime drafting and document formatting.',
    deskBg: '#F1F3F4',
    paperBg: '#FFFFFF',
    textColor: '#202124',
    accentColor: '#1A73E8',
  },
  dark: {
    id: 'dark',
    name: 'Studio Dark',
    subtitle: 'Carbon focus',
    description: 'Refined deep charcoal contrast designed for nighttime writing and reduced eye strain.',
    deskBg: '#16181C',
    paperBg: '#1E2227',
    textColor: '#E8EAED',
    accentColor: '#8AB4F8',
  },
  sepia: {
    id: 'sepia',
    name: 'Warm Paper',
    subtitle: 'Novelist & Scrivener',
    description: 'Warm parchment and rich cream paper reminiscent of print manuscripts and e-readers.',
    deskBg: '#EDE4D8',
    paperBg: '#FAF7F2',
    textColor: '#2C241E',
    accentColor: '#A05A2C',
  },
  sage: {
    id: 'sage',
    name: 'Soft Sage',
    subtitle: 'Evergreen sanctuary',
    description: 'Subtle pine ink on calming whisper-green tones designed for focused essaying and research.',
    deskBg: '#E5ECE6',
    paperBg: '#F6F9F6',
    textColor: '#1D2E24',
    accentColor: '#2E6E4D',
  },
};

export const applyThemeToDOM = (theme: ThemeMode) => {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
};

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: 'light',
      setTheme: (theme: ThemeMode) => {
        applyThemeToDOM(theme);
        set({ theme });
      },
    }),
    {
      name: 'writing-ai-theme',
      onRehydrateStorage: () => (state) => {
        if (state?.theme) {
          applyThemeToDOM(state.theme);
        } else {
          applyThemeToDOM('light');
        }
      },
    },
  ),
);

// Immediately sync on initial script load if document is available
if (typeof document !== 'undefined') {
  try {
    const stored = localStorage.getItem('writing-ai-theme');
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed?.state?.theme) {
        applyThemeToDOM(parsed.state.theme);
      } else {
        applyThemeToDOM('light');
      }
    } else {
      applyThemeToDOM('light');
    }
  } catch {
    applyThemeToDOM('light');
  }
}
