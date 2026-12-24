// ====================================================================
// MAUSAM - Source-Aware Map & Weather Provider Error Classifier
// Classifies HTTP/network/provider/zoom/glyph/style/config failures
// accurately so 404 glyph/tile misses, unsupported zoom, CORS, or
// transient network blips are NEVER misdiagnosed as missing API keys
// and NEVER break or reload the underlying global basemap.
// ====================================================================

export type MapErrorCategory =
  | 'unsupported-zoom'
  | 'coverage'
  | 'glyph'
  | 'style'
  | 'configuration'
  | 'malformed-response'
  | 'network'
  | 'authentication'
  | 'forbidden'
  | 'missing-resource'
  | 'rate-limit'
  | 'provider'
  | 'unknown';

export interface MapErrorContext {
  status?: number;
  message?: string;
  url?: string;
  sourceId?: string;
  providerId?: string;
  sourceType?: string;
  providerCode?: string;
}

export interface MapDiagnosticRecord {
  timestamp: string;
  provider?: string;
  sourceId?: string;
  url?: string;
  status?: number;
  category: MapErrorCategory;
  retryable: boolean;
  zoom?: number;
  projection?: string;
  activeLayer?: string;
  message: string;
}

const KEYLESS_PUBLIC_PROVIDERS = new Set([
  'openfreemap',
  'carto',
  'open-meteo',
  'openmeteo',
  'rainviewer',
  'osm',
  'openstreetmap',
  'overpass',
  'nominatim',
  'photon',
]);

const MAX_DIAGNOSTICS = 60;
const DEDUPE_WINDOW_MS = 30_000;
const diagnosticRecords: MapDiagnosticRecord[] = [];
const recentDiagnosticKeys = new Map<string, number>();

/**
 * Redacts sensitive query parameters (API keys, tokens, secrets) from URLs
 * before recording diagnostics.
 */
export function redactDiagnosticUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  return rawUrl
    .replace(/([?&](?:key|apikey|api_key|token|access_token|secret|signature)=)[^&\s#)]+/gi, '$1[REDACTED]')
    .slice(0, 320);
}

/**
 * Priority-ordered, source-aware classifier:
 *   A. Explicit structured provider code/reason
 *   B. URL / source type + HTTP status (glyph, style, zoom, coverage)
 *   C. Message pattern fallback
 *   D. Default 'unknown'
 *
 * Accepts either `(status?, message?, extra?)` for backwards compatibility
 * or a single structured `MapErrorContext` object.
 */
export function classifyMapError(
  statusOrContext?: number | MapErrorContext,
  message = ''
): MapErrorCategory {
  const ctx: MapErrorContext =
    typeof statusOrContext === 'object' && statusOrContext !== null
      ? statusOrContext
      : { status: statusOrContext as number | undefined, message };

  const status = ctx.status;
  const normalizedMsg = String(ctx.message || '').toLowerCase();
  const normalizedUrl = String(ctx.url || '').toLowerCase();
  const normalizedSource = String(ctx.sourceId || '').toLowerCase();
  const normalizedSourceType = String(ctx.sourceType || '').toLowerCase();
  const normalizedProvider = String(ctx.providerId || '').toLowerCase();
  const providerCode = String(ctx.providerCode || '').toLowerCase();

  // A. Structured provider code / reason
  if (
    providerCode.includes('not_configured') ||
    providerCode.includes('configuration') ||
    providerCode.includes('disabled') ||
    normalizedMsg.includes('not configured') ||
    normalizedMsg.includes('provider disabled')
  ) {
    return 'configuration';
  }

  if (
    providerCode.includes('zoom') ||
    normalizedMsg.includes('zoom level not supported') ||
    normalizedMsg.includes('zoom not supported') ||
    normalizedMsg.includes('zoom out of range') ||
    normalizedMsg.includes('max zoom exceeded') ||
    normalizedMsg.includes('unsupported zoom')
  ) {
    return 'unsupported-zoom';
  }

  if (
    providerCode.includes('malformed') ||
    providerCode.includes('invalid_json') ||
    normalizedMsg.includes('unexpected token') ||
    normalizedMsg.includes('invalid json') ||
    normalizedMsg.includes('malformed response') ||
    normalizedMsg.includes('unexpected content-type') ||
    normalizedMsg.includes('syntaxerror')
  ) {
    return 'malformed-response';
  }

  // B. Glyph / Style specific checks BEFORE generic 404 or auth handling
  const isGlyphRequest =
    normalizedSourceType === 'glyph' ||
    normalizedUrl.includes('/fonts/') ||
    normalizedMsg.includes('/fonts/') ||
    (normalizedUrl.includes('.pbf') && normalizedUrl.includes('font')) ||
    (normalizedMsg.includes('.pbf') && (normalizedMsg.includes('glyph') || normalizedMsg.includes('font')));

  if (isGlyphRequest) {
    return 'glyph';
  }

  const isStyleRequest =
    normalizedSourceType === 'style' ||
    normalizedUrl.includes('/styles/') ||
    normalizedMsg.includes('/styles/') ||
    normalizedMsg.includes('style is not done loading') ||
    normalizedMsg.includes('style json');

  if (isStyleRequest) {
    return 'style';
  }

  // C. HTTP Status handling
  if (status === 401) {
    return 'authentication';
  }

  if (status === 403 || normalizedMsg.includes('forbidden')) {
    return 'forbidden';
  }

  if (
    status === 429 ||
    normalizedMsg.includes('rate limit') ||
    normalizedMsg.includes('rate exceeded') ||
    normalizedMsg.includes('too many requests')
  ) {
    return 'rate-limit';
  }

  if (
    status === 404 ||
    normalizedMsg.includes('not found') ||
    normalizedMsg.includes('(404)')
  ) {
    const isRasterCoverageMiss =
      normalizedSourceType === 'raster' ||
      normalizedSource.includes('radar') ||
      normalizedSource.includes('satellite') ||
      normalizedSource.includes('mosdac') ||
      normalizedUrl.includes('rainviewer') ||
      /\/\d+\/\d+\/\d+\.(?:png|webp|jpg|jpeg)(?:\?|$)/i.test(normalizedUrl);
    if (isRasterCoverageMiss && !normalizedUrl.includes('/api/')) {
      return 'coverage';
    }
    return 'missing-resource';
  }

  if (
    normalizedMsg.includes('unauthorized') ||
    normalizedMsg.includes('invalid token') ||
    normalizedMsg.includes('invalid api key')
  ) {
    // Public keyless providers should never trigger false credential warnings
    if (KEYLESS_PUBLIC_PROVIDERS.has(normalizedProvider) && status !== 401) {
      return 'provider';
    }
    return 'authentication';
  }

  if (
    normalizedMsg.includes('no coverage') ||
    normalizedMsg.includes('outside coverage') ||
    normalizedMsg.includes('out of bounds')
  ) {
    return 'coverage';
  }

  if (
    normalizedMsg.includes('network') ||
    normalizedMsg.includes('failed to fetch') ||
    normalizedMsg.includes('cors') ||
    normalizedMsg.includes('load failed') ||
    normalizedMsg.includes('timeout') ||
    normalizedMsg.includes('aborterror')
  ) {
    return 'network';
  }

  if (typeof status === 'number' && status >= 500) {
    return 'provider';
  }

  return 'unknown';
}

/**
 * Only transient network, rate-limit, and 5xx server errors should be retried.
 * Never retry 401, 403, 404, unsupported-zoom, glyph, coverage, or config errors forever.
 */
export function isRetryableMapError(category: MapErrorCategory): boolean {
  return (
    category === 'network' ||
    category === 'rate-limit' ||
    category === 'provider'
  );
}

/**
 * Produces an honest, concise status message for a classified error.
 * NEVER renders "API key required" as a catch-all or for 403/404/429/zoom/network errors.
 */
export function formatMapErrorMessage(
  category: MapErrorCategory,
  providerLabel = 'Weather overlay'
): string {
  switch (category) {
    case 'unsupported-zoom':
      return 'This overlay has no native tiles at this zoom. The base map remains available.';
    case 'coverage':
      return 'This provider has no coverage for this area or zoom.';
    case 'glyph':
      return `${providerLabel} font fallback active.`;
    case 'style':
      return `${providerLabel} style could not finish loading. Base map recovery is available.`;
    case 'configuration':
      return 'This optional provider is not configured.';
    case 'malformed-response':
      return 'Provider returned an invalid response.';
    case 'network':
      return 'Provider temporarily unreachable. Retrying safely.';
    case 'authentication':
      return 'This optional provider rejected its credentials.';
    case 'forbidden':
      return `${providerLabel} access is restricted by upstream policy.`;
    case 'missing-resource':
      return `${providerLabel} resource unavailable for this sector.`;
    case 'rate-limit':
      return 'Provider rate limit reached. Showing the latest cached frame.';
    case 'provider':
      return `${providerLabel} upstream service temporarily unavailable.`;
    default:
      return `${providerLabel} is temporarily unavailable.`;
  }
}

/**
 * Records a bounded, deduplicated structured diagnostic entry for map/provider
 * errors without spamming the console or exposing secrets.
 */
export function recordMapDiagnostic(input: Omit<MapDiagnosticRecord, 'timestamp' | 'retryable'>): MapDiagnosticRecord | null {
  const now = Date.now();
  const safeUrl = redactDiagnosticUrl(input.url);
  const dedupeKey = `${input.category}|${input.sourceId ?? ''}|${input.provider ?? ''}|${input.status ?? ''}|${safeUrl ?? ''}|${input.message.slice(0, 80)}`;
  const prevTs = recentDiagnosticKeys.get(dedupeKey);
  if (prevTs !== undefined && now - prevTs < DEDUPE_WINDOW_MS) {
    return null;
  }

  recentDiagnosticKeys.set(dedupeKey, now);
  if (recentDiagnosticKeys.size > MAX_DIAGNOSTICS * 2) {
    for (const [k, ts] of recentDiagnosticKeys.entries()) {
      if (now - ts >= DEDUPE_WINDOW_MS) recentDiagnosticKeys.delete(k);
    }
  }

  const record: MapDiagnosticRecord = {
    timestamp: new Date(now).toISOString(),
    provider: input.provider,
    sourceId: input.sourceId,
    url: safeUrl,
    status: input.status,
    category: input.category,
    retryable: isRetryableMapError(input.category),
    zoom: input.zoom,
    projection: input.projection,
    activeLayer: input.activeLayer,
    message: input.message.slice(0, 240),
  };

  diagnosticRecords.push(record);
  if (diagnosticRecords.length > MAX_DIAGNOSTICS) {
    diagnosticRecords.shift();
  }

  const isDev =
    typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
  if (isDev && input.category !== 'glyph') {
    console.warn('[MAUSAM map diagnostic]', record);
  }

  return record;
}

export function getRecentMapDiagnostics(): readonly MapDiagnosticRecord[] {
  return diagnosticRecords;
}

export function clearMapDiagnostics(): void {
  diagnosticRecords.length = 0;
  recentDiagnosticKeys.clear();
}
