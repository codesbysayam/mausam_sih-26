// ====================================================================
// MAUSAM — Universal Global Reverse Geocoder
// Works accurately anywhere on Earth with zero hardcoded city, state,
// or country fallbacks:
//   1) Secure backend proxy /api/geocode/google (if configured)
//   2) OpenStreetMap Nominatim (zoom=18&addressdetails=1) with strict
//      Haversine <= 1.5 km sanity check
//   3) Clean formatted global coordinates (no fabricated place names)
// ====================================================================

import {
  getCachedValue,
  isRateLimitResponse,
  setCachedValue,
  triggerRateLimitBackoff,
} from '../utils/rateLimitGuard';

export interface GlobalResolvedLocation {
  primaryArea: string;
  secondaryArea: string;
  region: string;
  country: string;
  postalCode: string;
  breadcrumb: string;
  lat: number;
  lon: number;
  source: 'GOOGLE_GEOCODE' | 'OSM_NOMINATIM' | 'COORDINATES_ONLY';
}

export const MAX_GLOBAL_GEOCODE_DISTANCE_KM = 1.5;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatCoordLabel(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns}, ${Math.abs(lon).toFixed(5)}°${ew}`;
}

export function isWithinGeocodeRadius(
  targetLat: number,
  targetLon: number,
  returnedLat: unknown,
  returnedLon: unknown,
  maxKm: number = MAX_GLOBAL_GEOCODE_DISTANCE_KM
): boolean {
  const rLat = Number(returnedLat);
  const rLon = Number(returnedLon);
  if (
    !Number.isFinite(targetLat) ||
    !Number.isFinite(targetLon) ||
    !Number.isFinite(rLat) ||
    !Number.isFinite(rLon)
  ) {
    return false;
  }
  return haversineKm(targetLat, targetLon, rLat, rLon) <= maxKm;
}

const globalCache = new Map<string, { value: GlobalResolvedLocation; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<GlobalResolvedLocation>>();
const GLOBAL_CACHE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_COOLDOWN_KEY = 'mausam:google_geocode_unavailable_until';
const MAX_CACHE_ENTRIES = 160;
let googleGeocodeUnavailableUntil = 0;

function getGoogleCooldownUntil(): number {
  if (googleGeocodeUnavailableUntil > Date.now()) return googleGeocodeUnavailableUntil;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = Number(sessionStorage.getItem(GOOGLE_COOLDOWN_KEY) || 0);
      if (Number.isFinite(raw) && raw > Date.now()) {
        googleGeocodeUnavailableUntil = raw;
        return raw;
      }
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
  return 0;
}

function setGoogleCooldown(durationMs: number): void {
  const until = Date.now() + durationMs;
  googleGeocodeUnavailableUntil = until;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(GOOGLE_COOLDOWN_KEY, String(until));
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
}

export function clearGlobalLocationCache(): void {
  globalCache.clear();
  inFlightRequests.clear();
  googleGeocodeUnavailableUntil = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(GOOGLE_COOLDOWN_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

function storeInCache(key: string, value: GlobalResolvedLocation): void {
  if (globalCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = globalCache.keys().next().value;
    if (oldest) globalCache.delete(oldest);
  }
  globalCache.set(key, { value, timestamp: Date.now() });
}

export async function resolveGlobalLocation(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<GlobalResolvedLocation> {
  const coordLabel = formatCoordLabel(lat, lon);
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = globalCache.get(key);
  if (cached && Date.now() - cached.timestamp < GLOBAL_CACHE_TTL_MS) {
    return cached.value;
  }

  const existingInFlight = inFlightRequests.get(key);
  if (existingInFlight && !signal) {
    return existingInFlight;
  }

  const runLookup = async (): Promise<GlobalResolvedLocation> => {
  // 1) Try secure backend Google Geocoding proxy (best global sub-locality accuracy)
  if (Date.now() >= getGoogleCooldownUntil()) {
    try {
      const gRes = await fetch(
        `/api/geocode/google?lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(
          lon.toFixed(6)
        )}`,
        { signal, headers: { Accept: 'application/json' } }
      );
      if (gRes.ok) {
        const contentType = gRes.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const g = await gRes.json();
          if (typeof g?.primaryArea === 'string' && g.primaryArea.trim().length > 0) {
            const resolved: GlobalResolvedLocation = {
              primaryArea: g.primaryArea.trim(),
              secondaryArea: typeof g.secondaryArea === 'string' ? g.secondaryArea.trim() : '',
              region: typeof g.region === 'string' ? g.region.trim() : '',
              country: typeof g.country === 'string' ? g.country.trim() : '',
              postalCode: typeof g.postalCode === 'string' ? g.postalCode.trim() : '',
              breadcrumb: typeof g.breadcrumb === 'string' ? g.breadcrumb.trim() : '',
              lat,
              lon,
              source: 'GOOGLE_GEOCODE',
            };
            storeInCache(key, resolved);
            return resolved;
          }
        }
      } else if (gRes.status === 503 || gRes.status === 404) {
        // Persist cooldown for 10 minutes across reloads so unconfigured proxy isn't hit repeatedly
        setGoogleCooldown(10 * 60 * 1000);
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      setGoogleCooldown(60 * 1000);
    }
  }

  // 2) Global OSM Nominatim fallback with strict <= 1.5 km distance verification & rate-limit guard
  const nomCacheKey = `nom_rev_${key}`;
  try {
    const cachedNom = getCachedValue<Record<string, any>>(nomCacheKey);
    let data: Record<string, any> | null = cachedNom;

    if (!data) {
      const url =
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
        `&lat=${encodeURIComponent(lat.toFixed(6))}` +
        `&lon=${encodeURIComponent(lon.toFixed(6))}` +
        `&zoom=18&addressdetails=1`;

      const res = await fetch(url, {
        signal,
        headers: { Accept: 'application/json', 'Accept-Language': 'en' },
      });
      const text = await res.text();
      if (isRateLimitResponse(res.status, text)) {
        triggerRateLimitBackoff(30_000);
      } else if (res.ok) {
        data = JSON.parse(text) as Record<string, any>;
        if (isWithinGeocodeRadius(lat, lon, data?.lat, data?.lon)) {
          setCachedValue(nomCacheKey, data, 30 * 60 * 1000);
        }
      }
    }

    if (data && isWithinGeocodeRadius(lat, lon, data?.lat, data?.lon)) {
        const a: Record<string, string | undefined> = data?.address || {};

        const primaryArea = (
          a.neighbourhood ||
          a.quarter ||
          a.suburb ||
          a.hamlet ||
          a.village ||
          a.town ||
          a.municipality ||
          a.city_district ||
          a.city ||
          a.county ||
          coordLabel
        ).trim();

        const secondaryArea = (
          a.town ||
          a.municipality ||
          a.city_district ||
          a.city ||
          a.county ||
          ''
        ).trim();
        const region = (a.state || a.region || a.province || '').trim();
        const country = (a.country || '').trim();
        const postalCode = (a.postcode || '').trim();

        const seen = new Set<string>([primaryArea.toLowerCase()]);
        const breadcrumb = [secondaryArea, region, country, postalCode]
          .filter((v) => {
            if (!v) return false;
            const k = v.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          })
          .join(' · ');

        const resolved: GlobalResolvedLocation = {
          primaryArea,
          secondaryArea,
          region,
          country,
          postalCode,
          breadcrumb,
          lat,
          lon,
          source: 'OSM_NOMINATIM',
        };
        storeInCache(key, resolved);
        return resolved;
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
  }

  // 3) Guaranteed clean global fallback (never cached, zero fabricated names)
  return {
    primaryArea: coordLabel,
    secondaryArea: '',
    region: '',
    country: '',
    postalCode: '',
    breadcrumb: 'Exact Coordinates',
    lat,
    lon,
    source: 'COORDINATES_ONLY',
  };
  };

  if (signal) {
    return runLookup();
  }
  const pending = runLookup().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, pending);
  return pending;
}
