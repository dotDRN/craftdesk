import React, { useEffect, useRef, useState } from 'react';
import { FileText, Folder } from 'lucide-react';
import { useSettingsStore } from '../../stores/useSettingsStore';

export type InlineTreeMode = 'newFile' | 'newFolder' | 'renameFile' | 'renameFolder';

export interface InlineTreeInputProps {
  mode: InlineTreeMode;
  initialValue?: string;
  siblingNames: string[];
  onCommit: (finalName: string) => Promise<void>;
  onCancel: () => void;
}

const INVALID_SEGMENT_CHARS = /[\\:*?"<>|]/;

export const InlineTreeInput: React.FC<InlineTreeInputProps> = ({
  mode,
  initialValue = '',
  siblingNames,
  onCommit,
  onCancel,
}) => {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const settledRef = useRef(false);

  const isFolder = mode === 'newFolder' || mode === 'renameFolder';
  const isRename = mode === 'renameFile' || mode === 'renameFolder';

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (isRename && initialValue) {
      if (mode === 'renameFile') {
        const dotIdx = initialValue.lastIndexOf('.');
        if (dotIdx > 0) {
          el.setSelectionRange(0, dotIdx);
          return;
        }
      }
      el.select();
    }
  }, [initialValue, isRename, mode]);

  const normalizeFinalName = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (mode === 'newFile') {
      const lastSeg = trimmed.split('/').pop() || trimmed;
      if (!lastSeg.includes('.')) {
        const defaultExt = useSettingsStore.getState().files.defaultNewFileExtension || '.md';
        return `${trimmed}${defaultExt}`;
      }
    } else if (mode === 'renameFile' && !trimmed.includes('.') && initialValue.includes('.')) {
      const oldExt = initialValue.slice(initialValue.lastIndexOf('.'));
      return `${trimmed}${oldExt}`;
    }
    return trimmed;
  };

  const validateValue = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return 'Name cannot be empty.';
    if (INVALID_SEGMENT_CHARS.test(trimmed)) {
      return 'Contains invalid characters (\\ : * ? " < > |).';
    }
    if (isRename && trimmed.includes('/')) {
      return 'Rename cannot include "/".';
    }
    const segments = trimmed.split('/').filter(Boolean);
    if (segments.some((s) => s === '.' || s === '..')) {
      return 'Invalid path segment.';
    }
    const candidate = normalizeFinalName(trimmed);
    const baseName = candidate.split('/').pop() || candidate;
    if (!trimmed.includes('/')) {
      const siblingSet = new Set(
        siblingNames
          .filter((n) => !isRename || n.toLowerCase() !== initialValue.toLowerCase())
          .map((n) => n.toLowerCase()),
      );
      if (siblingSet.has(baseName.toLowerCase())) {
        return isFolder
          ? 'A folder with this name already exists.'
          : 'A file with this name already exists.';
      }
    }
    return null;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setValue(next);
    if (next.trim()) {
      setError(validateValue(next));
    } else {
      setError(null);
    }
  };

  const submit = async () => {
    if (settledRef.current || submitting) return;
    const trimmed = value.trim();
    if (!trimmed) {
      settledRef.current = true;
      onCancel();
      return;
    }
    if (isRename && trimmed === initialValue) {
      settledRef.current = true;
      onCancel();
      return;
    }

    const validationErr = validateValue(trimmed);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const finalName = normalizeFinalName(trimmed);
    setSubmitting(true);
    try {
      await onCommit(finalName);
      settledRef.current = true;
    } catch (err: any) {
      setError(err?.message || 'Operation failed.');
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!value.trim()) {
        setError('Name cannot be empty.');
        return;
      }
      void submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      settledRef.current = true;
      onCancel();
    }
  };

  const handleBlur = () => {
    if (settledRef.current || submitting) return;
    const trimmed = value.trim();
    if (!trimmed || (isRename && trimmed === initialValue) || validateValue(trimmed)) {
      settledRef.current = true;
      onCancel();
      return;
    }
    void submit();
  };

  return (
    <div className="my-0.5" data-testid={`inline-tree-input-${mode}`}>
      <div className="flex items-center gap-1.5 px-1 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-focus)]">
        {isFolder ? (
          <Folder size={14} className="text-[var(--accent-primary)] shrink-0" />
        ) : (
          <FileText size={14} className="text-[var(--text-muted)] shrink-0" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={value}
          disabled={submitting}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          onClick={(e) => e.stopPropagation()}
          placeholder={isFolder ? 'Folder name...' : 'File name (e.g. Chapter 1.md)...'}
          aria-label={isFolder ? 'Folder name' : 'File name'}
          className="w-full min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
        />
      </div>
      {error && (
        <div
          role="alert"
          data-testid="inline-tree-error"
          className="mt-0.5 px-1.5 py-0.5 text-[10px] text-[var(--status-error)] bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded"
        >
          {error}
        </div>
      )}
    </div>
  );
};
