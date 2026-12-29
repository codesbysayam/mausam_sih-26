import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Check, ChevronDown, Send, ShieldAlert } from 'lucide-react';
import type { LocationRecord } from '../../types';
import type { WarningRecord } from '../../types/warningTypes';
import type { PushSeverityThreshold } from '../../services/warningPushService';
import { useDistrictWarningPush } from '../../hooks/useDistrictWarningPush';

interface DistrictPushToggleProps {
  selectedLocation?: LocationRecord;
  warnings?: WarningRecord[];
}

const THRESHOLD_OPTIONS: Array<{ value: PushSeverityThreshold; label: string; detail: string }> = [
  { value: 'red', label: 'Red Only', detail: 'Extreme warnings only' },
  { value: 'orange', label: 'Orange & Red', detail: 'Severe & extreme alerts' },
  { value: 'yellow', label: 'All (Yellow+)', detail: 'Watch, alert & warning' },
];

export const DistrictPushToggle: React.FC<DistrictPushToggleProps> = ({
  selectedLocation,
  warnings = [],
}) => {
  const push = useDistrictWarningPush(selectedLocation, warnings);
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const isUnsupported = push.permission === 'unsupported' || push.channel === 'unavailable';
  const isDenied = push.permission === 'denied';
  const statusLabel = isUnsupported
    ? 'Unsupported'
    : isDenied
    ? 'Blocked'
    : push.isSyncing
    ? 'Syncing'
    : push.enabled
    ? push.channel === 'web-push'
      ? 'Push Active'
      : 'Alerts On'
    : 'Alerts Off';

  const statusToneClass = push.enabled
    ? 'text-[var(--m-ok)] border-[var(--m-ok)]/40 bg-[var(--m-ok)]/10'
    : isDenied
    ? 'text-[var(--m-danger)] border-[var(--m-danger)]/40 bg-[var(--m-danger)]/10'
    : 'text-[var(--m-text-muted)] border-[var(--m-border)] bg-[var(--m-surface-1)]';

  const shortDistrict =
    push.targetDistrict.length > 20
      ? `${push.targetDistrict.slice(0, 18)}…`
      : push.targetDistrict;

  return (
    <div ref={containerRef} className="relative inline-flex items-stretch">
      <button
        id="btn-district-push-toggle"
        type="button"
        role="switch"
        aria-checked={push.enabled}
        aria-label={`District severe weather notifications for ${push.targetDistrict}: ${statusLabel}`}
        disabled={isUnsupported || push.isSyncing}
        onClick={() => void push.toggle()}
        className={`inline-flex items-center gap-2 px-3 py-2 min-h-[42px] rounded-l-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed m-focus-ring ${
          push.enabled
            ? 'bg-[var(--m-surface-2)] text-[var(--m-text-primary)] border-[var(--m-ok)]/50 hover:bg-[var(--m-surface-1)]'
            : 'bg-[var(--m-surface-inset)] text-[var(--m-text-secondary)] border-[var(--m-border)] hover:bg-[var(--m-surface-2)] hover:text-[var(--m-text-primary)]'
        }`}
      >
        {push.enabled ? (
          <BellRing className="w-3.5 h-3.5 text-[var(--m-ok)] shrink-0" />
        ) : isDenied || isUnsupported ? (
          <BellOff className="w-3.5 h-3.5 text-[var(--m-text-muted)] shrink-0" />
        ) : (
          <Bell className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0" />
        )}
        <span className="whitespace-nowrap">{shortDistrict}</span>
        <span
          className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[10px] leading-none uppercase tracking-wider ${statusToneClass}`}
        >
          {statusLabel}
        </span>
      </button>

      <button
        id="btn-district-push-settings"
        type="button"
        aria-label="Configure district notification threshold"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center px-2 min-h-[42px] rounded-r-lg border border-l-0 transition-colors cursor-pointer m-focus-ring ${
          push.enabled
            ? 'bg-[var(--m-surface-2)] border-[var(--m-ok)]/50 text-[var(--m-text-primary)] hover:bg-[var(--m-surface-1)]'
            : 'bg-[var(--m-surface-inset)] border-[var(--m-border)] text-[var(--m-text-muted)] hover:bg-[var(--m-surface-2)] hover:text-[var(--m-text-primary)]'
        }`}
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
      </button>

      {menuOpen && (
        <div
          id="popover-district-push-settings"
          role="dialog"
          aria-label="District Warning Notification Settings"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[290px] max-w-[calc(100vw-24px)] rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] shadow-xl p-3 flex flex-col gap-2.5"
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--m-border)]">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[var(--m-text-primary)] truncate">
                {push.targetDistrict}
              </div>
              <div className="text-[10px] text-[var(--m-text-muted)] font-mono">
                {push.channel === 'web-push'
                  ? 'Background Web Push active'
                  : push.pushAvailable
                  ? 'Local browser alerts (open tab)'
                  : 'In-app & active-tab alerts'}
              </div>
            </div>
            <span
              className={`shrink-0 px-1.5 py-0.5 rounded border font-mono text-[10px] leading-none uppercase ${statusToneClass}`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--m-text-muted)]">
              IMD Severity Threshold
            </span>
            {THRESHOLD_OPTIONS.map((option) => {
              const selected = push.minSeverity === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => void push.setMinSeverity(option.value)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--m-accent)]/15 border-[var(--m-accent)]/50 text-[var(--m-text-primary)]'
                      : 'bg-[var(--m-surface-inset)] border-[var(--m-border)] text-[var(--m-text-secondary)] hover:bg-[var(--m-surface-2)]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">{option.label}</div>
                    <div className="text-[10px] text-[var(--m-text-muted)]">{option.detail}</div>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0" />}
                </button>
              );
            })}
          </div>

          {!push.pushAvailable && !isUnsupported && (
            <div className="flex items-start gap-1.5 p-2 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[10px] text-[var(--m-text-muted)] leading-relaxed">
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--m-accent)] shrink-0 mt-0.5" />
              <span>
                Background push notifications are not configured. Alerts remain available in
                MAUSAM.
              </span>
            </div>
          )}

          {push.lastError && (
            <div className="text-[10px] text-[var(--m-danger)] bg-[var(--m-danger)]/10 border border-[var(--m-danger)]/30 rounded-lg px-2 py-1.5">
              {push.lastError}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1 border-t border-[var(--m-border)]">
            <button
              type="button"
              disabled={!push.enabled || push.permission !== 'granted'}
              onClick={() => push.sendTestAlert()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--m-surface-inset)] hover:bg-[var(--m-surface-2)] border border-[var(--m-border)] text-[11px] font-semibold text-[var(--m-text-primary)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-3 h-3 text-[var(--m-accent)]" />
              <span>Send Test</span>
            </button>
            <button
              type="button"
              onClick={() => void push.toggle()}
              disabled={isUnsupported || push.isSyncing}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--m-accent)] hover:opacity-90 text-[11px] font-semibold text-[var(--m-on-accent)] transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {push.enabled ? 'Disable' : 'Enable'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
