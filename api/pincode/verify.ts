// ====================================================================
// MAUSAM — Vercel Serverless Route (/api/pincode/verify)
// Thin adapter delegating directly to shared/pincodeVerifier.ts so
// production matches Express /api/pincode/verify contract identically.
// ====================================================================

import { verifyIndianPinRequest } from '../../shared/pincodeVerifier.js';

function parseQuery(req: any): Record<string, string> {
  if (req?.query && typeof req.query === 'object' && Object.keys(req.query).length > 0) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === 'string') out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === 'string') out[k] = v[0];
    }
    return out;
  }
  try {
    const urlStr = String(req?.url || '');
    const queryIndex = urlStr.indexOf('?');
    if (queryIndex === -1) return {};
    const params = new URLSearchParams(urlStr.slice(queryIndex));
    const out: Record<string, string> = {};
    for (const [k, v] of params.entries()) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export default async function handler(req: any, res: any) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.setHeader?.('Allow', 'GET, HEAD, OPTIONS');
    if (typeof res.status === 'function') return res.status(204).end?.();
    res.statusCode = 204;
    return res.end?.();
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader?.('Allow', 'GET, HEAD, OPTIONS');
    const body = { ok: false, error: 'Method not allowed' };
    if (typeof res.status === 'function') return res.status(405).json(body);
    res.statusCode = 405;
    res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
    return res.end?.(JSON.stringify(body));
  }

  const query = parseQuery(req);
  const result = await verifyIndianPinRequest({
    pincode: query.pincode,
    locality: query.locality,
    district: query.district,
    state: query.state,
  });

  if (result.cacheControl) {
    res.setHeader?.('Cache-Control', result.cacheControl);
  }
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(result.status).json(result.body);
  }
  res.statusCode = result.status;
  return res.end?.(JSON.stringify(result.body));
}
