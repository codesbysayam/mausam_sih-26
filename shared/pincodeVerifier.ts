// ====================================================================
// MAUSAM — Shared India Post PIN Code Verifier
// Single authoritative verification engine shared by:
//   - Express route:   server/routes/pincodeRoutes.ts (/api/pincode/verify)
//   - Vercel function: api/pincode/verify.ts          (/api/pincode/verify)
//
// Strictly validates 6-digit Indian PIN format, queries allowlisted
// https://api.postalpincode.in/pincode/{PIN}, verifies locality /
// district / state alignment, and caches verified responses briefly.
// ====================================================================

export interface IndiaPostOffice {
  Name?: string;
  BranchType?: string;
  District?: string;
  State?: string;
  Block?: string;
  Division?: string;
}

export type PinVerificationReason =
  | 'VERIFIED'
  | 'INVALID_FORMAT'
  | 'NOT_FOUND'
  | 'MISMATCH'
  | 'UPSTREAM_UNAVAILABLE';

export interface VerifiedPinPayload {
  ok: true;
  pin: string | null;
  verified: boolean;
  reason: PinVerificationReason;
  postOfficeMatch: string | null;
  districtMatch: string | null;
  stateMatch: string | null;
  checkedAt: string;
}

export interface VerifyIndianPinQuery {
  pincode?: unknown;
  locality?: unknown;
  district?: unknown;
  state?: unknown;
}

export interface VerifyIndianPinResult {
  status: number;
  body: VerifiedPinPayload;
  cacheControl?: string;
}

export const PIN_RE = /^[1-9][0-9]{5}$/;
const UPSTREAM_ORIGIN = 'https://api.postalpincode.in';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 4500;

interface CacheEntry {
  offices: IndiaPostOffice[] | null;
  expiresAt: number;
}

const upstreamPinCache = new Map<string, CacheEntry>();

export function clearPinVerificationCache(): void {
  upstreamPinCache.clear();
}

function cleanParam(raw: unknown, maxLen = 80): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function norm(value?: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ');
}

function storeUpstreamCache(pin: string, offices: IndiaPostOffice[] | null, ttlMs: number): void {
  if (upstreamPinCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = upstreamPinCache.keys().next().value;
    if (oldestKey !== undefined) upstreamPinCache.delete(oldestKey);
  }
  upstreamPinCache.set(pin, { offices, expiresAt: Date.now() + ttlMs });
}

export function matchOfficesToContext(
  offices: IndiaPostOffice[],
  locality: string,
  district: string,
  state: string
): {
  matched: boolean;
  office: IndiaPostOffice | null;
} {
  const targetState = norm(state);
  const targetDistrict = norm(district);
  const targetLocality = norm(locality);

  // Strict state check when caller supplied state
  const statePool = targetState
    ? offices.filter((po) => {
        const poState = norm(po.State);
        return poState.length > 0 && (poState.includes(targetState) || targetState.includes(poState));
      })
    : offices;

  if (statePool.length === 0) {
    return { matched: false, office: null };
  }

  // Strict district check when caller supplied district (matches District or Division)
  const districtPool = targetDistrict
    ? statePool.filter((po) => {
        const poDist = norm(po.District);
        const poDiv = norm(po.Division);
        return (
          (poDist.length > 0 && (poDist.includes(targetDistrict) || targetDistrict.includes(poDist))) ||
          (poDiv.length > 0 && (poDiv.includes(targetDistrict) || targetDistrict.includes(poDiv)))
        );
      })
    : statePool;

  // Reject when district explicitly disagrees with all offices in that PIN
  if (targetDistrict && districtPool.length === 0) {
    return { matched: false, office: null };
  }

  const candidatePool = districtPool.length > 0 ? districtPool : statePool;

  const localityMatch = targetLocality
    ? candidatePool.find((po) => {
        const name = norm(po.Name);
        const block = norm(po.Block);
        return (
          (name.length > 0 && (name.includes(targetLocality) || targetLocality.includes(name))) ||
          (block.length > 0 && (block.includes(targetLocality) || targetLocality.includes(block)))
        );
      })
    : undefined;

  return {
    matched: true,
    office: localityMatch || candidatePool[0] || null,
  };
}

async function fetchIndiaPostOffices(
  pin: string,
  fetchImpl: typeof fetch = fetch
): Promise<IndiaPostOffice[] | null | 'UNAVAILABLE'> {
  const cached = upstreamPinCache.get(pin);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.offices;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    // Allowlisted fixed origin + strictly validated 6-digit numeric PIN
    const targetUrl = new URL(`/pincode/${encodeURIComponent(pin)}`, UPSTREAM_ORIGIN);
    if (targetUrl.origin !== UPSTREAM_ORIGIN) {
      return 'UNAVAILABLE';
    }

    const res = await fetchImpl(targetUrl.toString(), {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MAUSAM-Observatory/1.0',
      },
    });

    if (!res.ok) {
      return 'UNAVAILABLE';
    }

    const payload = (await res.json()) as Array<{
      Status?: string;
      PostOffice?: IndiaPostOffice[] | null;
    }>;

    const entry = Array.isArray(payload) ? payload[0] : null;
    const offices = Array.isArray(entry?.PostOffice) ? entry.PostOffice : [];

    if (entry?.Status !== 'Success' || offices.length === 0) {
      storeUpstreamCache(pin, null, NEGATIVE_CACHE_TTL_MS);
      return null;
    }

    storeUpstreamCache(pin, offices, CACHE_TTL_MS);
    return offices;
  } catch {
    return 'UNAVAILABLE';
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyIndianPinRequest(
  query: VerifyIndianPinQuery,
  options?: { fetchImpl?: typeof fetch; nowIso?: string }
): Promise<VerifyIndianPinResult> {
  const rawPin = cleanParam(query.pincode, 12).replace(/\s+/g, '');
  const locality = cleanParam(query.locality, 80);
  const district = cleanParam(query.district, 80);
  const state = cleanParam(query.state, 80);
  const checkedAt = options?.nowIso || new Date().toISOString();

  if (!PIN_RE.test(rawPin)) {
    return {
      status: 200,
      cacheControl: 'public, max-age=600',
      body: {
        ok: true,
        pin: null,
        verified: false,
        reason: 'INVALID_FORMAT',
        postOfficeMatch: null,
        districtMatch: null,
        stateMatch: null,
        checkedAt,
      },
    };
  }

  const offices = await fetchIndiaPostOffices(rawPin, options?.fetchImpl ?? fetch);
  if (offices === 'UNAVAILABLE') {
    return {
      status: 200,
      cacheControl: 'no-store',
      body: {
        ok: true,
        pin: rawPin,
        verified: false,
        reason: 'UPSTREAM_UNAVAILABLE',
        postOfficeMatch: null,
        districtMatch: null,
        stateMatch: null,
        checkedAt,
      },
    };
  }

  if (offices === null) {
    return {
      status: 200,
      cacheControl: 'public, max-age=600',
      body: {
        ok: true,
        pin: null,
        verified: false,
        reason: 'NOT_FOUND',
        postOfficeMatch: null,
        districtMatch: null,
        stateMatch: null,
        checkedAt,
      },
    };
  }

  const match = matchOfficesToContext(offices, locality, district, state);
  if (!match.matched || !match.office) {
    return {
      status: 200,
      cacheControl: 'public, max-age=600',
      body: {
        ok: true,
        pin: null,
        verified: false,
        reason: 'MISMATCH',
        postOfficeMatch: null,
        districtMatch: null,
        stateMatch: null,
        checkedAt,
      },
    };
  }

  return {
    status: 200,
    cacheControl: 'public, max-age=3600',
    body: {
      ok: true,
      pin: rawPin,
      verified: true,
      reason: 'VERIFIED',
      postOfficeMatch: match.office.Name || null,
      districtMatch: match.office.District || null,
      stateMatch: match.office.State || null,
      checkedAt,
    },
  };
}
