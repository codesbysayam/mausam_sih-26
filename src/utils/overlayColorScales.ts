// ====================================================================
// MAUSAM Editable Weather Overlay Color Scales
// Strictly non-green observatory scales adapted from DESIGN.md Section 4
// with safe localStorage persistence and CSS gradient generation.
// ====================================================================

import { safeStorageGet, safeStorageSet } from './safeStorage';

export type CustomizableOverlayId = 'wind' | 'conditions' | 'rain';

export interface ColorScaleStop {
  value: number;
  color: string;
}

export interface OverlayScaleDefinition {
  id: CustomizableOverlayId;
  label: string;
  unit: string;
  minLimit: number;
  maxLimit: number;
  step: number;
  stops: ColorScaleStop[];
}

export type CustomOverlayScaleMap = Partial<Record<CustomizableOverlayId, ColorScaleStop[]>>;

export const CUSTOM_OVERLAY_SCALES_STORAGE_KEY = 'mausam_custom_overlay_scales_v1';

export const DEFAULT_OVERLAY_SCALES: Record<CustomizableOverlayId, OverlayScaleDefinition> = {
  wind: {
    id: 'wind',
    label: 'Wind Speed',
    unit: 'kt',
    minLimit: 0,
    maxLimit: 120,
    step: 1,
    stops: [
      { value: 0, color: '#1e293b' },
      { value: 5, color: '#3b528b' },
      { value: 10, color: '#2563eb' },
      { value: 20, color: '#60a5fa' },
      { value: 30, color: '#f59e0b' },
      { value: 40, color: '#f97316' },
      { value: 60, color: '#dc2626' },
    ],
  },
  conditions: {
    id: 'conditions',
    label: 'Temperature',
    unit: '°C',
    minLimit: -60,
    maxLimit: 60,
    step: 1,
    stops: [
      { value: -20, color: '#4c1d95' },
      { value: 0, color: '#1d4ed8' },
      { value: 12, color: '#60a5fa' },
      { value: 22, color: '#cbd5e1' },
      { value: 30, color: '#f59e0b' },
      { value: 38, color: '#f97316' },
      { value: 45, color: '#991b1b' },
    ],
  },
  rain: {
    id: 'rain',
    label: 'Rain & Thunder',
    unit: 'mm/3h',
    minLimit: 0,
    maxLimit: 200,
    step: 0.1,
    stops: [
      { value: 0.2, color: '#93c5fd' },
      { value: 2, color: '#3b82f6' },
      { value: 8, color: '#1d4ed8' },
      { value: 20, color: '#f59e0b' },
      { value: 40, color: '#ef4444' },
      { value: 70, color: '#9d174d' },
    ],
  },
};

export const CUSTOMIZABLE_OVERLAY_IDS: readonly CustomizableOverlayId[] = [
  'wind',
  'conditions',
  'rain',
];

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;

export function isCustomizableOverlayId(id: string): id is CustomizableOverlayId {
  return id === 'wind' || id === 'conditions' || id === 'rain';
}

export function isValidHexColor(hex: string): boolean {
  return typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim());
}

export function cloneStops(stops: readonly ColorScaleStop[]): ColorScaleStop[] {
  return stops.map((stop) => ({ value: stop.value, color: stop.color.toLowerCase() }));
}

export function normalizeScaleStops(stops: readonly ColorScaleStop[]): ColorScaleStop[] {
  const valid = stops
    .filter(
      (stop) =>
        stop &&
        typeof stop.value === 'number' &&
        Number.isFinite(stop.value) &&
        isValidHexColor(stop.color)
    )
    .map((stop) => ({
      value: Math.round(stop.value * 100) / 100,
      color: stop.color.trim().toLowerCase(),
    }))
    .sort((a, b) => a.value - b.value);

  return valid;
}

export function buildGradientCss(stops: readonly ColorScaleStop[]): string {
  const normalized = normalizeScaleStops(stops);
  if (normalized.length === 0) {
    return 'linear-gradient(90deg, #1e293b 0%, #2563eb 50%, #f97316 100%)';
  }
  if (normalized.length === 1) {
    return `linear-gradient(90deg, ${normalized[0].color} 0%, ${normalized[0].color} 100%)`;
  }
  const minVal = normalized[0].value;
  const maxVal = normalized[normalized.length - 1].value;
  const span = maxVal - minVal;

  const segments = normalized.map((stop, idx) => {
    const pct =
      span > 0
        ? Math.round(((stop.value - minVal) / span) * 1000) / 10
        : Math.round((idx / (normalized.length - 1)) * 1000) / 10;
    return `${stop.color} ${pct}%`;
  });

  return `linear-gradient(90deg, ${segments.join(', ')})`;
}

export function getScaleLegendLabels(
  id: CustomizableOverlayId,
  customMap: CustomOverlayScaleMap
): { min: string; mid: string; max: string; unit: string; gradientCss: string; isCustom: boolean } {
  const def = DEFAULT_OVERLAY_SCALES[id];
  const rawCustom = customMap[id];
  const hasValidCustom = Array.isArray(rawCustom) && normalizeScaleStops(rawCustom).length >= 2;
  const effective = hasValidCustom ? normalizeScaleStops(rawCustom) : def.stops;

  const minVal = effective[0].value;
  const maxVal = effective[effective.length - 1].value;
  const midStop = effective[Math.floor((effective.length - 1) / 2)];
  const midVal = midStop ? midStop.value : (minVal + maxVal) / 2;

  const formatVal = (v: number) => {
    if (def.id === 'conditions') return `${v}°C`;
    if (def.id === 'wind') return `${v} kt`;
    return `${v} mm`;
  };

  return {
    min: formatVal(minVal),
    mid: formatVal(midVal),
    max: formatVal(maxVal),
    unit: def.unit,
    gradientCss: buildGradientCss(effective),
    isCustom: hasValidCustom,
  };
}

export function getEffectiveOverlayScale(
  id: CustomizableOverlayId,
  customMap: CustomOverlayScaleMap
): ColorScaleStop[] {
  const rawCustom = customMap[id];
  if (Array.isArray(rawCustom)) {
    const normalized = normalizeScaleStops(rawCustom);
    if (normalized.length >= 2) return normalized;
  }
  return cloneStops(DEFAULT_OVERLAY_SCALES[id].stops);
}

export function loadCustomOverlayScales(): CustomOverlayScaleMap {
  try {
    const raw = safeStorageGet('local', CUSTOM_OVERLAY_SCALES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: CustomOverlayScaleMap = {};
    for (const id of CUSTOMIZABLE_OVERLAY_IDS) {
      const candidate = (parsed as Record<string, unknown>)[id];
      if (Array.isArray(candidate)) {
        const normalized = normalizeScaleStops(candidate as ColorScaleStop[]);
        if (normalized.length >= 2) {
          out[id] = normalized;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function persistCustomOverlayScales(map: CustomOverlayScaleMap): void {
  try {
    safeStorageSet('local', CUSTOM_OVERLAY_SCALES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function saveCustomOverlayScale(
  id: CustomizableOverlayId,
  stops: readonly ColorScaleStop[],
  currentMap?: CustomOverlayScaleMap
): CustomOverlayScaleMap {
  const normalized = normalizeScaleStops(stops);
  const base = currentMap ? { ...currentMap } : loadCustomOverlayScales();
  if (normalized.length < 2) {
    return base;
  }
  const next: CustomOverlayScaleMap = {
    ...base,
    [id]: normalized,
  };
  persistCustomOverlayScales(next);
  return next;
}

export function resetOverlayScale(
  id: CustomizableOverlayId,
  currentMap?: CustomOverlayScaleMap
): CustomOverlayScaleMap {
  const base = currentMap ? { ...currentMap } : loadCustomOverlayScales();
  const next: CustomOverlayScaleMap = { ...base };
  delete next[id];
  persistCustomOverlayScales(next);
  return next;
}
