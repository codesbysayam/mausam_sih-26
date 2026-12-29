import type { WeatherWarning, WarningSeverity } from '../../types/warnings';
import { ALL_INDIA_STATES_MET_PROFILES } from '../../data/allIndiaStatesProfiles';
import { INDIA_SVG_BOUNDS, projectIndiaGeoToSvg } from './indiaWindField';

export type LightningPrecision = 'cap-exact' | 'state-area';

export interface IndiaLightningMarker {
  id: string;
  title: string;
  description: string;
  severity: WarningSeverity;
  hazard: 'LIGHTNING' | 'THUNDERSTORM';
  state: string;
  district: string;
  source: string;
  sourceUrl: string | null;
  issuedAt: string;
  validUntil: string | null;
  lat: number;
  lng: number;
  x: number;
  y: number;
  precision: LightningPrecision;
  color: string;
  ringRadius: number;
}

const STATE_CENTROIDS = new Map<string, { lat: number; lng: number; name: string }>();
for (const profile of ALL_INDIA_STATES_MET_PROFILES) {
  const entry = { lat: profile.lat, lng: profile.lng, name: profile.name };
  STATE_CENTROIDS.set(profile.name.toLowerCase(), entry);
  STATE_CENTROIDS.set(profile.code.toLowerCase(), entry);
  STATE_CENTROIDS.set(profile.id.toLowerCase(), entry);
  if (Array.isArray(profile.aliases)) {
    for (const alias of profile.aliases) {
      STATE_CENTROIDS.set(alias.toLowerCase(), entry);
    }
  }
}

export function isLightningOrConvectiveWarning(warning: WeatherWarning): boolean {
  if (!warning) return false;
  if (warning.hazard === 'LIGHTNING' || warning.hazard === 'THUNDERSTORM') return true;
  const text = `${warning.title || ''} ${warning.description || ''}`.toLowerCase();
  return /\b(lightning|thunderstorm|thunder\s*squall|cloud[\s-]to[\s-]ground|electrical\s*storm)\b/.test(
    text
  );
}

export function getLightningSeverityColor(severity: WarningSeverity): string {
  switch (severity) {
    case 'RED':
      return '#EF4444';
    case 'ORANGE':
      return '#F97316';
    case 'YELLOW':
      return '#FACC15';
    default:
      return '#38BDF8';
  }
}

export function isSafeExternalAlertUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isWithinIndiaMapBounds(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= INDIA_SVG_BOUNDS.minLat - 1.5 &&
    lat <= INDIA_SVG_BOUNDS.maxLat + 1.5 &&
    lng >= INDIA_SVG_BOUNDS.minLng - 1.5 &&
    lng <= INDIA_SVG_BOUNDS.maxLng + 1.5
  );
}

/**
 * Extracts verified, active IMD/NDMA SACHET CAP lightning & thunderstorm markers
 * mapped into India SVG viewBox space. Never fabricates discharge events.
 */
export function buildLightningMarkers(warnings: WeatherWarning[] = []): IndiaLightningMarker[] {
  const seen = new Set<string>();
  const markers: IndiaLightningMarker[] = [];

  for (const warning of warnings) {
    if (!warning || !warning.id || seen.has(warning.id)) continue;
    if (warning.status === 'EXPIRED' || warning.status === 'CANCELLED') continue;
    if (!isLightningOrConvectiveWarning(warning)) continue;

    let lat: number | null = null;
    let lng: number | null = null;
    let precision: LightningPrecision = 'state-area';
    let resolvedState = warning.state || '';

    if (
      typeof warning.latitude === 'number' &&
      typeof warning.longitude === 'number' &&
      isWithinIndiaMapBounds(warning.latitude, warning.longitude)
    ) {
      lat = warning.latitude;
      lng = warning.longitude;
      precision = 'cap-exact';
    } else {
      const candidates = [
        warning.state,
        warning.unionTerritory,
        warning.subdivision,
        ...(warning.affectedRegions || []),
      ]
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().toLowerCase());

      for (const candidate of candidates) {
        const match = STATE_CENTROIDS.get(candidate);
        if (match) {
          lat = match.lat;
          lng = match.lng;
          resolvedState = resolvedState || match.name;
          precision = 'state-area';
          break;
        }
      }
    }

    if (lat === null || lng === null) continue;
    if (!isWithinIndiaMapBounds(lat, lng)) continue;

    const svgPoint = projectIndiaGeoToSvg(lng, lat);
    const x = Math.max(8, Math.min(INDIA_SVG_BOUNDS.width - 8, svgPoint.x));
    const y = Math.max(8, Math.min(INDIA_SVG_BOUNDS.height - 8, svgPoint.y));

    const hazard: 'LIGHTNING' | 'THUNDERSTORM' =
      warning.hazard === 'LIGHTNING' ||
      /\blightning\b/i.test(`${warning.title || ''} ${warning.description || ''}`)
        ? 'LIGHTNING'
        : 'THUNDERSTORM';

    const ringRadius =
      warning.severity === 'RED'
        ? 22
        : warning.severity === 'ORANGE'
        ? 17
        : 13;

    seen.add(warning.id);
    markers.push({
      id: warning.id,
      title: warning.title || 'Thunderstorm & Lightning Warning',
      description: warning.description || warning.title || 'Official IMD/CAP convective discharge alert.',
      severity: warning.severity || 'UNKNOWN',
      hazard,
      state: resolvedState || 'India',
      district: warning.district || '',
      source: warning.sender || warning.source || 'NDMA/SACHET',
      sourceUrl: isSafeExternalAlertUrl(warning.sourceUrl),
      issuedAt: warning.issuedAt,
      validUntil: warning.validUntil || null,
      lat,
      lng,
      x,
      y,
      precision,
      color: getLightningSeverityColor(warning.severity || 'UNKNOWN'),
      ringRadius,
    });
  }

  return markers;
}

export function getLightningSeverityRank(severity: WarningSeverity): number {
  switch (severity) {
    case 'RED':
      return 3;
    case 'ORANGE':
      return 2;
    case 'YELLOW':
      return 1;
    default:
      return 0;
  }
}

export function summarizeLightningFeed(
  markers: IndiaLightningMarker[],
  feedStatus: 'LOADING' | 'LIVE' | 'STALE' | 'UNAVAILABLE'
): {
  count: number;
  capExactCount: number;
  highestSeverity: WarningSeverity;
  label: string;
} {
  let capExactCount = 0;
  let highestSeverity: WarningSeverity = 'UNKNOWN';
  let bestRank = -1;

  for (const m of markers) {
    if (m.precision === 'cap-exact') capExactCount += 1;
    const rank = getLightningSeverityRank(m.severity);
    if (rank > bestRank) {
      bestRank = rank;
      highestSeverity = m.severity;
    }
  }

  if (feedStatus === 'LOADING') {
    return { count: 0, capExactCount: 0, highestSeverity: 'UNKNOWN', label: 'Loading IMD/CAP feed…' };
  }
  if (feedStatus === 'UNAVAILABLE' && markers.length === 0) {
    return { count: 0, capExactCount: 0, highestSeverity: 'UNKNOWN', label: 'CAP feed unavailable' };
  }
  if (markers.length === 0) {
    return { count: 0, capExactCount: 0, highestSeverity: 'GREEN', label: '0 Active Lightning Alerts' };
  }
  return {
    count: markers.length,
    capExactCount,
    highestSeverity,
    label: `${markers.length} Active IMD/CAP ${markers.length === 1 ? 'Alert' : 'Alerts'}`,
  };
}
