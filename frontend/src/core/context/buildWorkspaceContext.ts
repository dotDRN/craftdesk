import type { LexicalEditor } from 'lexical';
import {
  extractCanonicalPlainText,
  extractCanonicalProseText,
  sanitizeSnapshotToPlainText,
} from '../../features/formats/CanonicalDocument';
import { useContextStore } from '../../stores/useContextStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useSettingsStore } from '../../stores/useSettingsStore';

export interface WorkspaceContextSnapshot {
  pinnedContext: string;
  temporaryContext: string;
  activeTabPath: string | null;
  activeDocumentExcerpt: string;
  otherOpenTabsContext: string;
  combinedExplicitContext: string;
}

export function buildWorkspaceContext(options?: {
  activeEditor?: LexicalEditor | null;
  proseMode?: 'markdown' | 'prose';
}): WorkspaceContextSnapshot {
  const proseMode = options?.proseMode ?? 'prose';
  const activeEditor = options?.activeEditor ?? null;

  const ctxStoreState = useContextStore.getState();
  const pinnedContext = ctxStoreState.getCompiledPermanentContext
    ? ctxStoreState.getCompiledPermanentContext()
    : ctxStoreState.getCompiledContext();
  const temporaryContext = ctxStoreState.getCompiledTemporaryContext
    ? ctxStoreState.getCompiledTemporaryContext()
    : '';
  const wsState = useWorkspaceStore.getState();
  const activeTabPath = wsState.activeTabPath;
  const openTabs = wsState.openTabs;
  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const extractDoc = (doc: NonNullable<typeof activeTab>['canonicalContent']) =>
    proseMode === 'markdown'
      ? extractCanonicalPlainText(doc)
      : extractCanonicalProseText(doc);

  const aiSettings = useSettingsStore.getState().ai;
  const activeMaxChars = aiSettings.activeDocExcerptChars;
  const otherMaxChars = aiSettings.otherTabsExcerptChars;

  let activeDocumentExcerpt = '';
  if (activeEditor) {
    let editorText = '';
    try {
      activeEditor.getEditorState().read(() => {
        const rootEl = activeEditor.getRootElement();
        editorText = rootEl?.innerText || '';
      });
    } catch {
      // Fallback to store tab content
    }
    if (editorText.trim()) {
      activeDocumentExcerpt = editorText.slice(0, activeMaxChars);
    }
  }

  if (!activeDocumentExcerpt && activeTab) {
    if (activeTab.canonicalContent) {
      const text = extractDoc(activeTab.canonicalContent);
      if (text.trim()) {
        activeDocumentExcerpt = text.slice(0, activeMaxChars);
      }
    } else if (activeTab.cleanSnapshot) {
      const text = sanitizeSnapshotToPlainText(activeTab.cleanSnapshot);
      if (text.trim()) {
        activeDocumentExcerpt = text.slice(0, activeMaxChars);
      }
    }
  }

  const contextStore = useContextStore.getState();
  const otherOpenTabBlocks: string[] = [];
  for (const tab of openTabs) {
    if (tab.path === activeTabPath) continue;
    if (contextStore.isAttached(tab.path)) continue;
    let tabText = '';
    if (tab.canonicalContent) {
      tabText = extractDoc(tab.canonicalContent);
    } else if (tab.cleanSnapshot) {
      tabText = sanitizeSnapshotToPlainText(tab.cleanSnapshot);
    }
    if (tabText.trim()) {
      otherOpenTabBlocks.push(
        `=== OPEN WORKSPACE TAB: ${tab.path} ===\n${tabText.trim().slice(0, otherMaxChars)}`,
      );
    }
  }

  const otherOpenTabsContext = otherOpenTabBlocks.join('\n\n');
  const combinedExplicitContext = [pinnedContext, otherOpenTabsContext]
    .filter((s) => s && s.trim().length > 0)
    .join('\n\n');

  return {
    pinnedContext,
    temporaryContext,
    activeTabPath,
    activeDocumentExcerpt,
    otherOpenTabsContext,
    combinedExplicitContext,
  };
}
