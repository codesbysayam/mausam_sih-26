/*
 * MAUSAM Service Worker Freshness Metadata Helper
 * Stamps cached HTTP 200 API responses with cache timestamp, volatility tier,
 * and max-age so offline/fallback payloads are never misrepresented as live.
 */
self.mausamStampResponse = async function mausamStampResponse(response, tier, maxAgeSeconds) {
  try {
    if (!response) return null;
    if (response.type === 'opaque' || response.type === 'opaqueredirect') {
      return response;
    }
    if (response.status !== 200 || response.bodyUsed) {
      return response.status === 200 ? response : null;
    }

    var headers = new Headers(response.headers);
    headers.set('X-Mausam-Cached-At', new Date().toISOString());
    headers.set('X-Mausam-Cache-Tier', String(tier || 'meteorology'));
    headers.set('X-Mausam-Max-Age-Seconds', String(maxAgeSeconds || 7200));

    var body = await response.clone().arrayBuffer();
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: headers,
    });
  } catch (_err) {
    return response;
  }
};
