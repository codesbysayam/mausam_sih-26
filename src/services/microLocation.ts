// ====================================================================
// MAUSAM — Hyperlocal Micro-Area & Landmark Resolver
// Combines Nominatim zoom=18 reverse geocoding with a bounded 300m–500m
// OpenStreetMap Overpass lookup so towns like "Konnagar" resolve down
// to the exact para, road, building, temple, school, station, or shop.
// ====================================================================

import { haversineKm, isWithinReverseGeocodeRadius } from './indianAdminLocation';
import { fetchNominatimSafe, fetchOverpassSafe } from './rateSafeGeo';

export interface MicroLocationDetails {
  microName: string;       // Specific para, road, building, or nearest landmark
  locality: string;        // Neighbourhood / suburb / quarter / hamlet
  road: string;            // Nearest road / street
  town: string;            // Konnagar / etc.
  district: string;        // Hooghly / etc.
  state: string;           // West Bengal
  postcode: string;        // 712246
  nearestLandmark: string; // Nearest named landmark/shop/amenity within 300m–400m
  breadcrumb: string;      // "Road · Town · District · State · PIN"
  lat: number;
  lon: number;
}

const microCache = new Map<string, { value: MicroLocationDetails; timestamp: number }>();
const MICRO_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_SIZE = 120;

let overpassCooldownUntil = 0;

function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(5)},${lon.toFixed(5)}`;
}

function cleanDistrict(raw: string): string {
  return raw.replace(/\b(district|division)\b/gi, '').trim();
}

function formatCoordFallback(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(5)}°${lon >= 0 ? 'E' : 'W'}`;
}

async function fetchNearestOsmLandmark(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<{ road: string; landmark: string; areaName: string }> {
  if (Date.now() < overpassCooldownUntil) {
    return { road: '', landmark: '', areaName: '' };
  }

  const query = `
    [out:json][timeout:6];
    (
      way["name"]["highway"](around:200,${lat.toFixed(6)},${lon.toFixed(6)});
      node["name"]["amenity"](around:300,${lat.toFixed(6)},${lon.toFixed(6)});
      node["name"]["shop"](around:300,${lat.toFixed(6)},${lon.toFixed(6)});
      node["name"]["tourism"](around:300,${lat.toFixed(6)},${lon.toFixed(6)});
      node["name"]["railway"](around:400,${lat.toFixed(6)},${lon.toFixed(6)});
      node["name"]["place"~"neighbourhood|suburb|quarter|hamlet|locality"](around:500,${lat.toFixed(6)},${lon.toFixed(6)});
    );
    out center 25;
  `;

  try {
    const cacheKey = `micro_ovp_${lat.toFixed(4)}_${lon.toFixed(4)}`;
    const data = await fetchOverpassSafe(query, cacheKey, signal, 20 * 60 * 1000);
    const elements: Array<{
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }> = Array.isArray(data?.elements) ? data.elements : [];

    let nearestRoad = '';
    let nearestLandmark = '';
    let nearestArea = '';
    let bestRoadDist = Infinity;
    let bestLandmarkDist = Infinity;
    let bestAreaDist = Infinity;

    const distSq = (aLat: number, aLon: number) =>
      (aLat - lat) * (aLat - lat) + (aLon - lon) * (aLon - lon);

    for (const el of elements) {
      const tags = el.tags || {};
      const name = (tags['name:en'] || tags.name || '').trim();
      if (!name) continue;
      const eLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
      const eLon = typeof el.lon === 'number' ? el.lon : el.center?.lon;
      if (typeof eLat !== 'number' || typeof eLon !== 'number') continue;
      if (haversineKm(lat, lon, eLat, eLon) > 0.5) continue;

      const d = distSq(eLat, eLon);
      if (tags.highway) {
        if (d < bestRoadDist) {
          bestRoadDist = d;
          nearestRoad = name;
        }
      } else if (tags.place) {
        if (d < bestAreaDist) {
          bestAreaDist = d;
          nearestArea = name;
        }
      } else {
        if (d < bestLandmarkDist) {
          bestLandmarkDist = d;
          nearestLandmark = name;
        }
      }
    }

    return { road: nearestRoad, landmark: nearestLandmark, areaName: nearestArea };
  } catch {
    return { road: '', landmark: '', areaName: '' };
  }
}

export async function resolveMicroLocation(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<MicroLocationDetails> {
  const key = cacheKey(lat, lon);
  const cached = microCache.get(key);
  if (cached && Date.now() - cached.timestamp < MICRO_CACHE_TTL_MS) {
    return cached.value;
  }

  const nomUrl =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2` +
    `&lat=${encodeURIComponent(lat.toFixed(6))}` +
    `&lon=${encodeURIComponent(lon.toFixed(6))}` +
    `&zoom=18&addressdetails=1&namedetails=1&accept-language=en`;

  const [json, nearby] = await Promise.all([
    fetchNominatimSafe(nomUrl, `micro_nom_${key}`, signal, 30 * 60 * 1000).catch(() => null),
    fetchNearestOsmLandmark(lat, lon, signal),
  ]);

  let addr: Record<string, string | undefined> = {};
  let buildingOrAmenity = '';
  let nomVerified = false;
  if (json && isWithinReverseGeocodeRadius(lat, lon, json?.lat, json?.lon)) {
    addr = json?.address || {};
    buildingOrAmenity = (addr.building || addr.amenity || addr.shop || '').trim();
    nomVerified = true;
  }

  const road =
    [addr.house_number, addr.road || addr.residential || addr.pedestrian || addr.footway]
      .filter(Boolean)
      .join(' ')
      .trim() || nearby.road;

  const locality =
    (
      addr.neighbourhood ||
      addr.quarter ||
      addr.suburb ||
      addr.residential ||
      addr.hamlet ||
      addr.isolated_dwelling ||
      nearby.areaName ||
      ''
    ).trim();

  const town = (
    addr.town ||
    addr.city_district ||
    addr.municipality ||
    addr.village ||
    addr.city ||
    ''
  ).trim();

  const district = cleanDistrict(addr.state_district || addr.county || '');
  const state = (addr.state || '').trim();
  const postcode = (addr.postcode || '').trim();

  const nearLabel = nearby.landmark ? `Near ${nearby.landmark}` : '';

  // Strict hyperlocal headline priority so a broad town never hides the actual micro-area
  const microName =
    buildingOrAmenity ||
    locality ||
    nearLabel ||
    road ||
    town ||
    formatCoordFallback(lat, lon);

  const breadcrumbParts = [
    locality && locality.toLowerCase() !== microName.toLowerCase() ? locality : '',
    road && road.toLowerCase() !== microName.toLowerCase() ? road : '',
    town && town.toLowerCase() !== microName.toLowerCase() ? town : '',
    district &&
    district.toLowerCase() !== town.toLowerCase() &&
    district.toLowerCase() !== microName.toLowerCase()
      ? district
      : '',
    state && state.toLowerCase() !== microName.toLowerCase() ? state : '',
    postcode ? `PIN ${postcode}` : '',
  ].filter(Boolean);

  const seen = new Set<string>();
  const dedupedBreadcrumb = breadcrumbParts
    .filter((part) => {
      const k = part.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .join(' · ');

  const result: MicroLocationDetails = {
    microName,
    locality,
    road,
    town,
    district,
    state,
    postcode,
    nearestLandmark: nearby.landmark,
    breadcrumb: dedupedBreadcrumb,
    lat,
    lon,
  };

  if (nomVerified) {
    if (microCache.size >= MAX_CACHE_SIZE) {
      const oldestKey = microCache.keys().next().value;
      if (oldestKey) microCache.delete(oldestKey);
    }
    microCache.set(key, { value: result, timestamp: Date.now() });
  }

  return result;
}
