import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  ChevronDown,
  Cloud,
  Cpu,
  AlertTriangle,
  Settings,
  Check,
  Infinity as InfinityIcon,
} from 'lucide-react';
import {
  formatResetCountdown,
  useProviderStore,
  type EnabledModelOption,
  type QuotaStateStatus,
} from '../../stores/useProviderStore';
import { useUIStore } from '../../stores/useUIStore';

export interface ModelPickerPopoverProps {
  surface: 'chat' | 'interaction_bar';
  compact?: boolean;
  dropUp?: boolean;
}

function formatCtx(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
  return `${tokens}`;
}

function statusDotClass(status?: QuotaStateStatus): string {
  switch (status) {
    case 'warning':
      return 'bg-amber-500';
    case 'cooldown':
    case 'budget_reached':
      return 'bg-orange-500';
    case 'credits_exhausted':
    case 'offline':
      return 'bg-red-500';
    default:
      return 'bg-emerald-500';
  }
}

function barFillClass(pct: number | null, status?: QuotaStateStatus): string {
  if (status === 'cooldown' || status === 'budget_reached' || status === 'credits_exhausted') {
    return 'bg-red-500';
  }
  if (pct !== null && pct <= 20) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export const ModelPickerPopover: React.FC<ModelPickerPopoverProps> = ({
  surface,
  compact = false,
  dropUp = false,
}) => {
  const providers = useProviderStore((s) => s.providers);
  const quotaStatuses = useProviderStore((s) => s.quotaStatuses);
  const chatSelection = useProviderStore((s) => s.chatSelection);
  const interactionBarSelection = useProviderStore((s) => s.interactionBarSelection);
  const routingPrefs = useProviderStore((s) => s.routingPrefs);
  const setChatSelection = useProviderStore((s) => s.setChatSelection);
  const setInteractionBarSelection = useProviderStore((s) => s.setInteractionBarSelection);
  const fetchQuotaStatus = useProviderStore((s) => s.fetchQuotaStatus);
  const getEnabledModelOptions = useProviderStore((s) => s.getEnabledModelOptions);
  const resolveSurfaceModel = useProviderStore((s) => s.resolveSurfaceModel);
  const getLocalConcurrencyWarning = useProviderStore((s) => s.getLocalConcurrencyWarning);
  const setActiveDestination = useUIStore((s) => s.setActiveDestination);

  const [isOpen, setIsOpen] = useState(false);
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);
  const menuRef = useRef<HTMLDivElement>(null);
  const refreshedExpiredRef = useRef<Set<string>>(new Set());

  const options = useMemo(
    () => getEnabledModelOptions(),
    [providers, quotaStatuses, getEnabledModelOptions],
  );
  const selectedOpt = useMemo(
    () => resolveSurfaceModel(surface),
    [providers, quotaStatuses, chatSelection, interactionBarSelection, routingPrefs, surface, resolveSurfaceModel],
  );
  const vramWarning = useMemo(
    () => getLocalConcurrencyWarning(),
    [providers, chatSelection, interactionBarSelection, routingPrefs, getLocalConcurrencyWarning],
  );

  // Group options by provider
  const grouped = useMemo(() => {
    const groups: Array<{
      providerId: string;
      providerName: string;
      providerType: string;
      isLocal: boolean;
      items: EnabledModelOption[];
    }> = [];
    const byId = new Map<string, number>();
    for (const opt of options) {
      const idx = byId.get(opt.provider.id);
      if (idx === undefined) {
        byId.set(opt.provider.id, groups.length);
        groups.push({
          providerId: opt.provider.id,
          providerName: opt.provider.name,
          providerType: opt.provider.provider_type,
          isLocal: opt.isLocal,
          items: [opt],
        });
      } else {
        groups[idx].items.push(opt);
      }
    }
    return groups;
  }, [options]);

  // 1-second timer only while any model has a future reset_at
  const hasActiveReset = useMemo(() => {
    const now = Date.now() / 1000;
    return options.some((o) => o.quota?.reset_at && o.quota.reset_at > now);
  }, [options, nowSeconds]);

  useEffect(() => {
    if (!hasActiveReset) return;
    const timer = window.setInterval(() => {
      const cur = Date.now() / 1000;
      setNowSeconds(cur);
      for (const opt of options) {
        const ra = opt.quota?.reset_at;
        if (ra && ra <= cur && !refreshedExpiredRef.current.has(`${opt.key}:${ra}`)) {
          refreshedExpiredRef.current.add(`${opt.key}:${ra}`);
          fetchQuotaStatus();
          break;
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveReset, options, fetchQuotaStatus]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const badgeTestId = surface === 'chat' ? 'chat-model-badge' : 'bottom-ai-model-badge';
  const menuTestId = surface === 'chat' ? 'chat-model-menu' : 'bottom-ai-model-menu';

  const displayName = selectedOpt?.label || selectedOpt?.model || 'Local AI';
  const activeStatus = selectedOpt?.quota?.status;
  const activePct = selectedOpt?.quota?.remaining_percent ?? null;
  const activeResetAt = selectedOpt?.quota?.reset_at ?? null;
  const countdownText =
    activeResetAt && activeResetAt > nowSeconds
      ? formatResetCountdown(activeResetAt, nowSeconds)
      : '';

  const handleSelect = (opt: EnabledModelOption) => {
    const sel = { providerId: opt.provider.id, model: opt.model };
    if (surface === 'chat') {
      setChatSelection(sel);
    } else {
      setInteractionBarSelection(sel);
    }
    setIsOpen(false);
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (options.length > 0) {
            setIsOpen((prev) => !prev);
          }
        }}
        data-testid={badgeTestId}
        className={`flex items-center gap-1.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer ${
          compact ? 'h-7 px-2.5 text-[11px] font-medium' : 'px-2.5 py-1 text-xs font-medium'
        }`}
        title={`Active ${surface === 'chat' ? 'Chat' : 'Interaction Bar'} Model: ${displayName}`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(activeStatus)}`}
        />
        <Sparkles className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
        <span className="truncate max-w-[130px]">{displayName}</span>

        {selectedOpt?.isLocal ? (
          <span
            className="text-[10px] font-mono text-[var(--text-muted)] shrink-0"
            title="Local model (unlimited)"
          >
            ∞
          </span>
        ) : countdownText && (activeStatus === 'cooldown' || activeStatus === 'budget_reached') ? (
          <span className="text-[10px] font-mono text-orange-500 shrink-0">
            {countdownText}
          </span>
        ) : activePct !== null ? (
          <span
            className={`text-[10px] font-mono shrink-0 ${
              activePct <= 20 ? 'text-amber-500' : 'text-[var(--text-secondary)]'
            }`}
          >
            {Math.round(activePct)}%
          </span>
        ) : null}

        {options.length > 1 && (
          <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
        )}
      </button>

      {isOpen && options.length > 0 && (
        <div
          role="menu"
          data-testid={menuTestId}
          className={`absolute ${
            dropUp ? 'bottom-full mb-1.5 left-0' : 'top-full mt-1 left-0'
          } w-72 max-h-80 overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl py-1.5 z-50 text-xs`}
        >
          <div className="px-3 py-1.5 flex items-center justify-between border-b border-[var(--border-subtle)]">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {surface === 'chat' ? 'AI Chat Model' : 'Interaction Bar Model'}
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">Independent</span>
          </div>

          {grouped.map((group) => (
            <div key={group.providerId} className="py-1 border-b border-[var(--border-subtle)]/60 last:border-b-0">
              <div className="px-3 py-1 flex items-center justify-between text-[10px] font-semibold text-[var(--text-secondary)]">
                <span className="flex items-center gap-1.5 truncate">
                  {group.isLocal ? (
                    <Cpu className="w-3 h-3 text-emerald-500 shrink-0" />
                  ) : (
                    <Cloud className="w-3 h-3 text-sky-500 shrink-0" />
                  )}
                  <span className="truncate">{group.providerName}</span>
                </span>
                <span className="px-1.5 py-0.2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[9px] uppercase text-[var(--text-muted)]">
                  {group.isLocal ? 'Local' : 'Cloud'}
                </span>
              </div>

              {group.items.map((opt) => {
                const isSelected =
                  selectedOpt?.provider.id === opt.provider.id &&
                  selectedOpt?.model === opt.model;
                const q = opt.quota;
                const pct = q?.remaining_percent ?? (opt.isLocal ? 100 : null);
                const status = q?.status ?? 'available';
                const itemCountdown =
                  q?.reset_at && q.reset_at > nowSeconds
                    ? formatResetCountdown(q.reset_at, nowSeconds)
                    : '';

                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="menuitem"
                    data-testid={`model-option-${opt.provider.id}-${opt.model}`}
                    onClick={() => handleSelect(opt)}
                    className={`w-full text-left px-3 py-2 flex flex-col gap-1 hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(status)}`}
                        />
                        <span className="font-medium truncate">{opt.label}</span>
                        <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                          {formatCtx(opt.contextWindow)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {opt.isLocal ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-500">
                            <InfinityIcon className="w-3 h-3" />
                          </span>
                        ) : status === 'credits_exhausted' ? (
                          <span className="text-[10px] font-semibold text-red-500">
                            No Credits
                          </span>
                        ) : status === 'cooldown' || status === 'budget_reached' ? (
                          <span className="text-[10px] font-mono text-orange-500">
                            {itemCountdown ? `Resets ${itemCountdown}` : 'Limit'}
                          </span>
                        ) : pct !== null ? (
                          <span className="text-[10px] font-mono text-[var(--text-secondary)]">
                            {Math.round(pct)}%
                          </span>
                        ) : (
                          <span className="text-[10px] text-[var(--text-muted)]">Ready</span>
                        )}
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                        )}
                      </div>
                    </div>

                    {!opt.isLocal && pct !== null && (
                      <div className="w-full h-1 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barFillClass(pct, status)}`}
                          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {vramWarning && (
            <div
              data-testid="local-vram-warning"
              className="mx-2 my-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[10px] flex items-start gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{vramWarning}</span>
            </div>
          )}

          <div className="px-2 pt-1 mt-1 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setActiveDestination('settings');
              }}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
            >
              <Settings className="w-3 h-3" />
              <span>Manage Providers &amp; Limits</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
