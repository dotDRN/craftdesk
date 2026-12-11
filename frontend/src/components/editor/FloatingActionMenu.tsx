import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  CheckCheck,
  MoreHorizontal,
  Eye,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type { OperationId } from '../../core/operations/OperationRegistry';
import { formatResetCountdown, useProviderStore } from '../../stores/useProviderStore';

export interface FloatingActionMenuProps {
  position: { top: number; left: number } | null;
  onRewrite?: () => void;
  onSelectOperation?: (operationId: OperationId) => void;
  onClose: () => void;
}

export const FloatingActionMenu: React.FC<FloatingActionMenuProps> = ({
  position,
  onRewrite,
  onSelectOperation,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [isOverflowOpen, setIsOverflowOpen] = useState(false);
  const providers = useProviderStore((s) => s.providers);
  const hasAnyAvailableModel = useProviderStore((s) => s.hasAnyAvailableModel);
  const earliestResetAt = useProviderStore((s) => s.earliestResetAt);
  const isAiLocked = providers.length > 0 && !hasAnyAvailableModel;
  const resetHint = earliestResetAt
    ? `All AI models reached their limit — resets in ${formatResetCountdown(earliestResetAt)}`
    : 'All AI models reached their limit — check Settings';

  useEffect(() => {
    if (!position) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isOverflowOpen) {
          setIsOverflowOpen(false);
        } else {
          onClose();
        }
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOverflowOpen(false);
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [position, isOverflowOpen, onClose]);

  if (!position) return null;

  const handleOperationClick = (opId: OperationId) => {
    setIsOverflowOpen(false);
    if (onSelectOperation) {
      onSelectOperation(opId);
    } else if (opId === 'rewrite' && onRewrite) {
      onRewrite();
    }
  };

  return (
    <div
      ref={menuRef}
      onMouseDown={(e) => e.preventDefault()}
      className="fixed z-50 flex items-center gap-1 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-lg shadow-lg p-1 select-none"
      style={{
        top: `${Math.max(8, position.top)}px`,
        left: `${Math.max(60, Math.min(window.innerWidth - 60, position.left))}px`,
        transform: 'translateX(-50%)',
      }}
    >
      {/* Primary: Rewrite */}
      <button
        type="button"
        disabled={isAiLocked}
        onClick={(e) => {
          e.stopPropagation();
          if (!isAiLocked) handleOperationClick('rewrite');
        }}
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-text)] bg-[var(--accent-subtle)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-opacity cursor-pointer"
        title={isAiLocked ? resetHint : 'Rewrite selection with AI'}
      >
        <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
        <span>Rewrite</span>
      </button>

      {/* Primary: Fix Grammar */}
      <button
        type="button"
        disabled={isAiLocked}
        onClick={(e) => {
          e.stopPropagation();
          if (!isAiLocked) handleOperationClick('grammar');
        }}
        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[var(--status-success)] bg-[var(--status-success-bg)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-opacity cursor-pointer"
        title={isAiLocked ? resetHint : 'Fix grammar & typos'}
      >
        <CheckCheck className="w-3.5 h-3.5 text-[var(--status-success)]" />
        <span>Fix Grammar</span>
      </button>

      <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

      {/* Overflow Dropdown for Specialized Operations */}
      <div className="relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsOverflowOpen((prev) => !prev);
          }}
          className={`p-1.5 text-xs rounded-md transition-colors cursor-pointer ${
            isOverflowOpen
              ? 'bg-[var(--accent-subtle)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)]'
          }`}
          title="More editing operations"
          aria-label="More operations"
          aria-haspopup="menu"
          aria-expanded={isOverflowOpen}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        {isOverflowOpen && (
          <div
            role="menu"
            className="absolute left-0 mt-1.5 w-44 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50"
          >
            <button
              type="button"
              role="menuitem"
              disabled={isAiLocked}
              title={isAiLocked ? resetHint : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (!isAiLocked) handleOperationClick('improve_description');
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer text-left"
            >
              <Eye className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <div className="flex flex-col">
                <span className="font-medium">Improve Description</span>
                <span className="text-[10px] text-[var(--text-muted)]">Sensory imagery & detail</span>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={isAiLocked}
              title={isAiLocked ? resetHint : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (!isAiLocked) handleOperationClick('expand');
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer text-left"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <div className="flex flex-col">
                <span className="font-medium">Expand</span>
                <span className="text-[10px] text-[var(--text-muted)]">Pacing & interiority</span>
              </div>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={isAiLocked}
              title={isAiLocked ? resetHint : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (!isAiLocked) handleOperationClick('condense');
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer text-left"
            >
              <Minimize2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <div className="flex flex-col">
                <span className="font-medium">Condense</span>
                <span className="text-[10px] text-[var(--text-muted)]">Tighten & cut fluff</span>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
