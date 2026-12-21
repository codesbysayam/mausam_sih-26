// ====================================================================
// MAUSAM — Secure Google Geocoding API Proxy (Server-Only)
// Keeps GOOGLE_MAPS_API_KEY strictly on the server via process.env.
// Returns HTTP 503 with fallbackRecommended: true when unconfigured
// so the client transparently falls back to OSM Nominatim (<= 3 km).
// ====================================================================

const MAX_GEOCODE_DISTANCE_KM = 3;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');

  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed. Use GET.' });
  }

  const lat = Number(req.query?.lat);
  const lon = Number(req.query?.lon);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res
      .status(400)
      .json({ error: 'Valid lat (-90..90) and lon (-180..180) query params are required.' });
  }

  const key = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!key) {
    return res.status(503).json({
      error: 'GOOGLE_MAPS_API_KEY is not configured on the server.',
      fallbackRecommended: true,
    });
  }

  try {
    const url =
      `https://maps.googleapis.com/maps/api/geocode/json` +
      `?latlng=${encodeURIComponent(`${lat.toFixed(6)},${lon.toFixed(6)}`)}` +
      `&language=en` +
      `&key=${encodeURIComponent(key)}`;

    const gRes = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!gRes.ok) {
      return res.status(gRes.status).json({
        error: 'Geocoding request failed.',
        fallbackRecommended: true,
      });
    }

    const data = await gRes.json();
    const first = Array.isArray(data?.results) ? data.results[0] : null;
    if (!first) {
      return res.status(404).json({
        error: 'No geocode results found.',
        fallbackRecommended: true,
      });
    }

    const geomLat = Number(first?.geometry?.location?.lat);
    const geomLon = Number(first?.geometry?.location?.lng);
    if (
      Number.isFinite(geomLat) &&
      Number.isFinite(geomLon) &&
      haversineKm(lat, lon, geomLat, geomLon) > MAX_GEOCODE_DISTANCE_KM
    ) {
      return res.status(422).json({
        error: 'Geocode result exceeded 3 km distance threshold.',
        fallbackRecommended: true,
      });
    }

    const comps: Array<{ long_name: string; types: string[] }> = first.address_components || [];
    const pick = (type: string) => comps.find((c) => c.types.includes(type))?.long_name?.trim() || '';

    const primaryArea =
      pick('sublocality_level_3') ||
      pick('sublocality_level_2') ||
      pick('sublocality_level_1') ||
      pick('neighborhood') ||
      pick('locality') ||
      pick('administrative_area_level_3') ||
      pick('administrative_area_level_2') ||
      pick('administrative_area_level_1') ||
      pick('country');

    const secondaryArea = pick('locality') || pick('administrative_area_level_2');
    const region = pick('administrative_area_level_1');
    const country = pick('country');
    const postalCode = pick('postal_code');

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

    return res.status(200).json({
      source: 'GOOGLE_GEOCODE',
      primaryArea,
      secondaryArea,
      region,
      country,
      postalCode,
      breadcrumb,
      lat,
      lon,
    });
  } catch {
    return res.status(502).json({
      error: 'Failed to reach geocoding service.',
      fallbackRecommended: true,
    });
  }
}
