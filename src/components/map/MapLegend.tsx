import React from 'react';

interface MapLegendProps {
  metric: string;
}

export const MapLegend: React.FC<MapLegendProps> = ({ metric }) => {
  const normalizedMetric = (metric || '').toLowerCase();

  const getLegendItems = () => {
    if (normalizedMetric.includes('temp')) {
      return [
        { label: '≤ 15°C Cold', color: '#BFDBFE' },
        { label: '16–22°C Mild', color: '#60A5FA' },
        { label: '23–26°C Optimal', color: '#3B82F6' },
        { label: '27–30°C Warm', color: '#F59E0B' },
        { label: '31–34°C Hot', color: '#F97316' },
        { label: '≥ 35°C Heatwave', color: '#EF4444' },
      ];
    }
    if (normalizedMetric.includes('rain')) {
      return [
        { label: '0 mm (Dry)', color: '#1E2230' },
        { label: '< 5 mm (Light)', color: '#93C5FD' },
        { label: '5–15 mm (Moderate)', color: '#3B82F6' },
        { label: '15–30 mm (Heavy)', color: '#F97316' },
        { label: '> 30 mm (Very Heavy)', color: '#EF4444' },
      ];
    }
    if (normalizedMetric.includes('aqi') || normalizedMetric.includes('air')) {
      return [
        { label: '0–50 Good', color: '#3B82F6' },
        { label: '51–100 Satisfactory', color: '#93C5FD' },
        { label: '101–200 Moderate', color: '#FACC15' },
        { label: '201–300 Poor', color: '#F97316' },
        { label: '301–400 Very Poor', color: '#EF4444' },
        { label: '> 400 Severe', color: '#8B2635' },
      ];
    }
    if (normalizedMetric.includes('humid') || normalizedMetric.includes('rh')) {
      return [
        { label: '< 40% Dry', color: '#F97316' },
        { label: '40–55% Comfortable', color: '#F59E0B' },
        { label: '55–70% Normal', color: '#94A3B8' },
        { label: '70–85% Humid', color: '#93C5FD' },
        { label: '> 85% Very Humid', color: '#3B82F6' },
      ];
    }
    if (normalizedMetric.includes('wind')) {
      return [
        { label: '≤ 10 km/h Light', color: '#94A3B8' },
        { label: '11–20 km/h Moderate', color: '#93C5FD' },
        { label: '21–35 km/h Fresh', color: '#3B82F6' },
        { label: '36–50 km/h Strong', color: '#F97316' },
        { label: '> 50 km/h Squall', color: '#EF4444' },
      ];
    }
    if (normalizedMetric.includes('warn')) {
      return [
        { label: 'Normal (Routine)', color: '#3B82F6' },
        { label: 'Yellow Watch', color: '#FACC15' },
        { label: 'Orange Alert', color: '#F97316' },
        { label: 'Red Warning', color: '#EF4444' },
      ];
    }
    return [
      { label: '≤ 15°C Cold', color: '#BFDBFE' },
      { label: '16–22°C Mild', color: '#60A5FA' },
      { label: '23–26°C Optimal', color: '#3B82F6' },
      { label: '27–30°C Warm', color: '#F59E0B' },
      { label: '31–34°C Hot', color: '#F97316' },
      { label: '≥ 35°C Heatwave', color: '#EF4444' },
    ];
  };

  const items = getLegendItems();

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--m-text-secondary)] bg-[var(--m-surface-inset)] p-3 rounded-xl border border-[var(--m-border)]">
      <span className="font-mono font-semibold text-[var(--m-text-primary)] text-[10px] uppercase tracking-wider shrink-0">
        Legend
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((it, idx) => (
          <div
            key={idx}
            className="flex items-center gap-1.5 bg-[var(--m-surface-inset)] px-2 py-0.5 rounded-md border border-[var(--m-border)]"
          >
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/15"
              style={{ backgroundColor: it.color }}
            />
            <span className="text-[10px] font-mono text-[var(--m-text-secondary)] whitespace-nowrap">
              {it.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
