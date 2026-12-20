import React from 'react';
import { WeatherAlert, NavigationTab } from '../types';

interface AlertDetailModalProps {
  alert: WeatherAlert | null;
  onClose: () => void;
  onNavigateTab?: (tab: NavigationTab) => void;
  onDismissAlert?: (alertId: string) => void;
}

export const AlertDetailModal: React.FC<AlertDetailModalProps> = ({
  alert,
  onClose,
  onNavigateTab,
  onDismissAlert,
}) => {
  if (!alert) return null;

  const isSevere = alert.severity === 'severe' || alert.severity === 'extreme';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200 font-sans"
      onClick={onClose}
    >
      <div
        className="bg-[var(--m-surface-2)] card-border rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl relative flex flex-col gap-5 border border-[rgba(226, 219, 200,0.12)]"
        style={{ borderColor: alert.color || (isSevere ? '#E74C3C' : '#FFB703') }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-start gap-3 border-b border-[rgba(226, 219, 200,0.12)] pb-4">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-xl font-bold"
              style={{
                backgroundColor: isSevere ? 'rgba(231,76,60,0.2)' : 'rgba(59, 130, 246, 0.2)',
                color: alert.color || (isSevere ? '#E74C3C' : '#3B82F6'),
              }}
            >
              <span className="material-symbols-outlined text-[24px]">
                {isSevere ? 'warning' : 'campaign'}
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-lg border"
                  style={{
                    color: alert.color || (isSevere ? '#E74C3C' : '#3B82F6'),
                    borderColor: `${alert.color || (isSevere ? '#E74C3C' : '#3B82F6')}55`,
                    backgroundColor: `${alert.color || (isSevere ? '#E74C3C' : '#3B82F6')}15`,
                  }}
                >
                  {alert.agency}
                </span>
                <span className="text-xs text-[var(--m-text-secondary)] capitalize font-medium">
                  {alert.severity} Severity
                </span>
              </div>
              <h3 className="font-h3 text-base font-bold text-[var(--m-text-primary)] mt-1.5">
                {alert.title}
              </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[var(--m-surface-1)] card-border flex items-center justify-center text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] hover:border-[var(--m-accent)] transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Timestamps */}
        <div className="grid grid-cols-2 gap-3 bg-[var(--m-surface-1)] p-3.5 rounded-xl card-border text-xs">
          <div>
            <span className="text-[var(--m-text-secondary)] block text-xs font-medium mb-0.5">Issued Time</span>
            <span className="font-semibold text-[var(--m-text-primary)]">{alert.issuedAt}</span>
          </div>
          <div>
            <span className="text-[var(--m-text-secondary)] block text-xs font-medium mb-0.5">Valid Until</span>
            <span className="font-semibold text-[var(--m-accent)]">{alert.validUntil}</span>
          </div>
        </div>

        {/* Description */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs text-[var(--m-text-secondary)] font-semibold">
            Synoptic Meteorological Advisory
          </span>
          <p className="text-xs text-[var(--m-text-primary)] leading-relaxed bg-[var(--m-surface-1)] p-4 rounded-xl card-border">
            {alert.description}
          </p>
        </div>

        {/* Affected Districts */}
        {alert.affectedDistricts && alert.affectedDistricts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--m-text-secondary)] font-semibold">
              Affected Districts / Agro-Ecological Zones
            </span>
            <div className="flex flex-wrap gap-1.5">
              {alert.affectedDistricts.map((district, idx) => (
                <span
                  key={idx}
                  className="px-3 py-1 rounded-lg bg-[var(--m-surface-1)] border border-[rgba(226, 219, 200,0.12)] text-xs text-[var(--m-text-primary)]"
                >
                  📍 {district}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Mandatory Action Item */}
        {alert.actionItem && (
          <div className="bg-[#E74C3C]/10 border border-[#E74C3C]/30 rounded-xl p-4 flex items-start gap-3">
            <span className="material-symbols-outlined text-[#E74C3C] text-[20px] shrink-0 mt-0.5">
              task_alt
            </span>
            <div>
              <span className="text-xs text-[#E74C3C] font-semibold block">
                Recommended Action Directive
              </span>
              <p className="text-xs text-[var(--m-text-primary)] mt-1 leading-relaxed">
                {alert.actionItem}
              </p>
            </div>
          </div>
        )}

        {/* Actions Footer */}
        <div className="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-[rgba(226, 219, 200,0.12)]">
          {onDismissAlert && (
            <button
              onClick={() => {
                onDismissAlert(alert.id);
                onClose();
              }}
              className="text-xs text-[var(--m-text-secondary)] hover:text-[var(--m-text-primary)] underline cursor-pointer"
            >
              Acknowledge &amp; Dismiss
            </button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {alert.agency.includes('AGROMET') ? (
              <button
                onClick={() => {
                  onClose();
                  if (onNavigateTab) onNavigateTab('agromet');
                }}
                className="px-4 py-2 rounded-xl bg-[#3B82F6] text-[var(--m-on-accent)] text-xs font-semibold hover:bg-[#2563EB] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">agriculture</span>
                <span>Open Agromet Tab</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  onClose();
                  if (onNavigateTab) onNavigateTab('radar');
                }}
                className="px-4 py-2 rounded-xl bg-[var(--m-accent)] text-[#FFFFFF] text-xs font-semibold hover:bg-[var(--m-accent-hover)] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">radar</span>
                <span>Track on Radar</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
