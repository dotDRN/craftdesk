import React from 'react';
import { isDesktopRuntime } from '../core/filesystem/IFileSystemAdapter';

export const BrowserNotice: React.FC = () => {
  if (isDesktopRuntime()) {
    return null;
  }

  if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
    return null;
  }

  return (
    <div
      data-testid="browser-compatibility-notice"
      className="bg-[var(--status-warning-bg)] border-b border-[var(--status-warning-border)] text-[var(--text-primary)] px-4 py-2 text-xs text-center shrink-0 flex items-center justify-center gap-1.5"
    >
      <span role="img" aria-label="warning">⚠️</span>
      <span>
        <strong>Browser Compatibility Notice:</strong> Your current browser does not support the File System Access API. Please use a Chromium-based browser (Google Chrome, Microsoft Edge, Brave) to open and edit local folders directly.
      </span>
    </div>
  );
};
