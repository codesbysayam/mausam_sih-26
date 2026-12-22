import React, { useState } from 'react';
import {
  INITIAL_CROWDSOURCE_REPORTS,
  OBSERVATION_MESSAGES,
  WEATHER_EVENT_OPTIONS,
  type CitizenObservation,
} from '../data/crowdsourceData';
import type { WeatherEventType } from '../types';

export const CrowdsourceView: React.FC = () => {
  const [observations, setObservations] = useState<CitizenObservation[]>(INITIAL_CROWDSOURCE_REPORTS);
  const [eventType, setEventType] = useState<WeatherEventType>('Rain');
  const [locationText, setLocationText] = useState('');
  const [detailsText, setDetailsText] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const handleSaveLocalDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationText.trim() || !detailsText.trim()) return;
    const draft: CitizenObservation = {
      id: `LOCAL-${Date.now()}`,
      event: eventType,
      location: locationText.trim(),
      latitude: NaN,
      longitude: NaN,
      observedAt: new Date().toISOString(),
      details: detailsText.trim(),
      status: 'DRAFT',
    };
    setObservations((prev) => [draft, ...prev]);
    setLocationText('');
    setDetailsText('');
    setStatusNotice(
      'Saved locally as a draft only. No backend submission endpoint or IMD transmission is connected.'
    );
  };

  return (
    <div className="space-y-6 pb-12 text-[var(--m-text-secondary)]">
      <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-5 space-y-2">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#FBBF24]">
          Local Citizen Observations · Draft Mode Only
        </span>
        <h2 className="text-xl font-bold text-[var(--m-text-primary)] tracking-tight">
          Citizen Weather Observations
        </h2>
        <p className="text-xs sm:text-sm text-[var(--m-text-secondary)] leading-relaxed">
          Pre-filled sample reports and IMD transmission claims have been removed. Observations saved here remain local drafts in this browser session and are not transmitted to IMD or marked as verified.
        </p>
      </div>

      <form
        onSubmit={handleSaveLocalDraft}
        className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-mono uppercase text-[10px] text-[var(--m-text-muted)]">Condition</span>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value as WeatherEventType)}
              className="min-h-[40px] px-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[var(--m-text-primary)]"
            >
              {WEATHER_EVENT_OPTIONS.map((opt) => (
                <option key={opt.type} value={opt.type}>
                  {opt.type}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-mono uppercase text-[10px] text-[var(--m-text-muted)]">Location</span>
            <input
              type="text"
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
              placeholder="City or neighbourhood"
              className="min-h-[40px] px-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[var(--m-text-primary)]"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-mono uppercase text-[10px] text-[var(--m-text-muted)]">Observation Notes</span>
          <textarea
            rows={3}
            value={detailsText}
            onChange={(e) => setDetailsText(e.target.value)}
            placeholder="Describe observed weather conditions"
            className="p-3 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] text-[var(--m-text-primary)]"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            disabled={!locationText.trim() || !detailsText.trim()}
            className="min-h-[40px] px-4 rounded-lg bg-[var(--m-accent)] text-[var(--m-on-accent)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            Save Local Draft
          </button>
          {statusNotice && (
            <span className="text-xs text-[#FBBF24]">{statusNotice}</span>
          )}
        </div>
      </form>

      <div className="rounded-xl bg-[var(--m-surface-1)] border border-[var(--m-border)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--m-text-primary)]">
          Local Drafts ({observations.length})
        </h3>
        {observations.length === 0 ? (
          <p className="text-xs text-[var(--m-text-muted)]">
            No citizen observations available. Genuine verified submissions will appear once a backend submission and review service is connected.
          </p>
        ) : (
          <div className="space-y-2.5">
            {observations.map((obs) => (
              <div
                key={obs.id}
                className="p-3.5 rounded-lg bg-[var(--m-surface-inset)] border border-[var(--m-border)] space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--m-text-primary)]">
                    {obs.event} · {obs.location}
                  </span>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded border border-[#F59E0B]/35 bg-[#F59E0B]/12 text-[#FBBF24]">
                    {obs.status}
                  </span>
                </div>
                <p className="text-xs text-[var(--m-text-secondary)]">{obs.details}</p>
                <p className="text-[11px] font-mono text-[var(--m-text-muted)]">
                  {OBSERVATION_MESSAGES[obs.status]}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default CrowdsourceView;
