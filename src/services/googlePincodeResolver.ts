export interface GooglePinLocation {
  lat: number;
  lon: number;
  postalCode: string | null;
  primaryArea: string;
  sublocality_level_2?: string;
  sublocality_level_1?: string;
  neighborhood?: string;
  locality: string;
  district: string;
  state: string;
  country: string;
  countryCode: string;
  formattedAddress: string;
  source: 'GOOGLE_GEOCODE';
}

const pinCache = new Map<string, GooglePinLocation>();
const MAX_CACHE_ENTRIES = 300;

function storeCache(key: string, value: GooglePinLocation): void {
  if (pinCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = pinCache.keys().next().value;
    if (oldest !== undefined) pinCache.delete(oldest);
  }
  pinCache.set(key, value);
}

export function clearGooglePinClientCache(): void {
  pinCache.clear();
}

export async function fetchGooglePinLocation(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<GooglePinLocation | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = pinCache.get(key);
  if (cached) return cached;

  try {
    const res = await fetch(
      `/api/pincode/google?lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(
        lon.toFixed(6)
      )}`,
      { signal, headers: { Accept: 'application/json' } }
    );

    if (res.status === 429) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      return null;
    }

    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;

    const data = (await res.json()) as Partial<GooglePinLocation> & {
      code?: string;
      error?: { status?: string };
    };

    if (data?.code === 'QUOTA_EXCEEDED' || data?.error?.status === 'RESOURCE_EXHAUSTED') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      return null;
    }

    if (data?.source === 'GOOGLE_GEOCODE') {
      const normalized: GooglePinLocation = {
        lat: Number.isFinite(data.lat) ? (data.lat as number) : lat,
        lon: Number.isFinite(data.lon) ? (data.lon as number) : lon,
        postalCode: typeof data.postalCode === 'string' && data.postalCode.trim() ? data.postalCode.trim() : null,
        primaryArea: data.primaryArea || '',
        sublocality_level_2: data.sublocality_level_2 || '',
        sublocality_level_1: data.sublocality_level_1 || '',
        neighborhood: data.neighborhood || '',
        locality: data.locality || '',
        district: data.district || '',
        state: data.state || '',
        country: data.country || '',
        countryCode: data.countryCode || '',
        formattedAddress: data.formattedAddress || '',
        source: 'GOOGLE_GEOCODE',
      };
      storeCache(key, normalized);
      return normalized;
    }
    return null;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    return null;
  }
}
