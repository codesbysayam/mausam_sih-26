// ====================================================================
// MAUSAM — Secure Google Weather API Proxy (Server-Only)
// Keeps GOOGLE_WEATHER_API_KEY strictly on the server via process.env.
// Returns HTTP 503 with fallbackRecommended: true when not configured
// so the client transparently falls back to Open-Meteo without mocks.
// ====================================================================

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
    return res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) query params are required.' });
  }

  const key = process.env.GOOGLE_WEATHER_API_KEY;
  if (!key) {
    return res.status(503).json({
      error: 'GOOGLE_WEATHER_API_KEY is not configured on the server.',
      fallbackRecommended: true,
    });
  }

  try {
    const base = 'https://weather.googleapis.com/v1';
    const query = `key=${encodeURIComponent(key)}&location.latitude=${encodeURIComponent(
      lat.toFixed(6)
    )}&location.longitude=${encodeURIComponent(lon.toFixed(6))}`;

    const [currentRes, hourlyRes, dailyRes] = await Promise.all([
      fetch(`${base}/currentConditions:lookup?${query}`, { headers: { Accept: 'application/json' } }),
      fetch(`${base}/forecast/hours:lookup?${query}&hours=12`, { headers: { Accept: 'application/json' } }).catch(() => null),
      fetch(`${base}/forecast/days:lookup?${query}&days=10`, { headers: { Accept: 'application/json' } }).catch(() => null),
    ]);

    if (!currentRes.ok) {
      return res.status(currentRes.status).json({
        error: 'Google Weather API request failed.',
        fallbackRecommended: true,
      });
    }

    const current = await currentRes.json();
    const hourly = hourlyRes && hourlyRes.ok ? await hourlyRes.json().catch(() => null) : null;
    const daily = dailyRes && dailyRes.ok ? await dailyRes.json().catch(() => null) : null;

    return res.status(200).json({
      source: 'GOOGLE_WEATHER',
      lat,
      lon,
      current,
      hourly,
      daily,
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    return res.status(502).json({
      error: 'Failed to reach Google Weather API.',
      fallbackRecommended: true,
    });
  }
}
