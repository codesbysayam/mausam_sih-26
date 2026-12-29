import crypto from 'crypto';
import net from 'net';
import express from 'express';
import { z } from 'zod';
import { evaluateWebPushCapability } from '../core/serverCapabilities';

export type PushSeverityThreshold = 'red' | 'orange' | 'yellow';

export interface StoredPushSubscription {
  id: string;
  endpointHash: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  district: string;
  state: string;
  minSeverity: PushSeverityThreshold;
  createdAt: string;
  updatedAt: string;
}

export interface PushAvailability {
  pushAvailable: boolean;
  configured: boolean;
  publicKey: string | null;
  code?: 'PUSH_NOT_CONFIGURED';
}

export interface PushDeliveryJobResult {
  sent: number;
  skipped: boolean;
  available: boolean;
  code?: 'PUSH_NOT_CONFIGURED';
}

const MAX_SUBSCRIPTIONS = 500;
const subscriptionStore = new Map<string, StoredPushSubscription>();
let loggedPushUnavailableOnce = false;

const severitySchema = z.enum(['red', 'orange', 'yellow']);

const subscribeSchema = z.object({
  subscription: z.object({
    endpoint: z.string().min(12).max(2048),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({
      p256dh: z.string().min(16).max(256),
      auth: z.string().min(8).max(128),
    }),
  }),
  district: z.string().trim().min(1).max(120),
  state: z.string().trim().max(120).optional().default(''),
  minSeverity: severitySchema.optional().default('orange'),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().min(12).max(2048),
});

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateOrBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local
  }
  if (lower.startsWith('::ffff:')) {
    const mappedV4 = lower.slice('::ffff:'.length);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrBlockedIpv4(mappedV4);
    }
  }
  return false;
}

/**
 * Validates that a Web Push subscription endpoint is a public HTTPS URL
 * and does not target loopback, link-local, or private network addresses.
 */
export function isSafePushEndpoint(rawEndpoint: string): boolean {
  if (typeof rawEndpoint !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) return false;

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return false;
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4) {
    return !isPrivateOrBlockedIpv4(hostname);
  }
  if (ipVersion === 6) {
    return !isPrivateOrBlockedIpv6(hostname);
  }

  // Must contain at least one dot for a public FQDN
  if (!hostname.includes('.')) return false;

  return true;
}

export function hashPushEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

function logPushUnavailableOnce(): void {
  if (loggedPushUnavailableOnce) return;
  loggedPushUnavailableOnce = true;
  console.info(
    '[MAUSAM] Background Web Push disabled (optional VAPID configuration absent or incomplete). In-app alerts remain active.'
  );
}

/**
 * Checks whether all three optional server-side Web Push VAPID variables are validly set.
 * Never throws, never exposes VAPID_PRIVATE_KEY, and logs at most once if unavailable.
 */
export function getPushAvailability(): PushAvailability {
  const capability = evaluateWebPushCapability(process.env);
  if (!capability.available) {
    logPushUnavailableOnce();
    return {
      pushAvailable: false,
      configured: false,
      publicKey: null,
      code: 'PUSH_NOT_CONFIGURED',
    };
  }

  return {
    pushAvailable: true,
    configured: true,
    publicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
  };
}

export function isPushAvailable(): boolean {
  return getPushAvailability().pushAvailable;
}

/**
 * Helper for scheduled alert/notification jobs to skip remote Web Push delivery safely
 * when optional VAPID configuration is absent, without interrupting alert ingestion.
 */
export function runPushDeliverySafely(
  deliverWhenReady: () => Promise<number>
): Promise<PushDeliveryJobResult> {
  const availability = getPushAvailability();
  if (!availability.pushAvailable) {
    return Promise.resolve({
      sent: 0,
      skipped: true,
      available: false,
      code: 'PUSH_NOT_CONFIGURED',
    });
  }
  return deliverWhenReady().then((sent) => ({
    sent,
    skipped: false,
    available: true,
  }));
}

function setNoStore(res: express.Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
}

export function clearPushSubscriptionsForTest(): void {
  subscriptionStore.clear();
}

export function resetPushLogFlagForTest(): void {
  loggedPushUnavailableOnce = false;
}

export function getPushSubscriptionCount(): number {
  return subscriptionStore.size;
}

export const pushRouter = express.Router();

pushRouter.use((_req, res, next) => {
  setNoStore(res);
  next();
});

pushRouter.get('/config', (_req, res) => {
  const availability = getPushAvailability();
  res.json({
    ok: true,
    available: availability.pushAvailable,
    pushAvailable: availability.pushAvailable,
    configured: availability.configured,
    publicKey: availability.publicKey,
    code: availability.code,
    storageMode: 'memory',
  });
});

pushRouter.post('/subscribe', (req, res) => {
  const availability = getPushAvailability();
  if (!availability.pushAvailable) {
    res.status(503).json({
      ok: false,
      available: false,
      pushAvailable: false,
      code: 'PUSH_NOT_CONFIGURED',
      error: 'Background push notifications are not configured. Alerts remain available in MAUSAM.',
    });
    return;
  }

  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid push subscription payload.',
    });
    return;
  }

  const { subscription, district, state, minSeverity } = parsed.data;
  if (!isSafePushEndpoint(subscription.endpoint)) {
    res.status(400).json({
      ok: false,
      error: 'Push endpoint must be a valid public HTTPS URL.',
    });
    return;
  }

  const endpointHash = hashPushEndpoint(subscription.endpoint);
  const now = new Date().toISOString();
  const existing = subscriptionStore.get(endpointHash);

  if (!existing && subscriptionStore.size >= MAX_SUBSCRIPTIONS) {
    const oldestKey = subscriptionStore.keys().next().value;
    if (oldestKey) {
      subscriptionStore.delete(oldestKey);
    }
  }

  const record: StoredPushSubscription = {
    id: endpointHash.slice(0, 16),
    endpointHash,
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    district,
    state,
    minSeverity,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existing) {
    subscriptionStore.delete(endpointHash);
  }
  subscriptionStore.set(endpointHash, record);

  res.status(existing ? 200 : 201).json({
    ok: true,
    available: true,
    id: record.id,
    district: record.district,
    state: record.state,
    minSeverity: record.minSeverity,
    updatedAt: record.updatedAt,
    storageMode: 'memory',
    vapidConfigured: true,
  });
});

function handleUnsubscribe(req: express.Request, res: express.Response): void {
  const parsed = unsubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid unsubscribe payload.',
    });
    return;
  }

  if (!isSafePushEndpoint(parsed.data.endpoint)) {
    res.status(400).json({
      ok: false,
      error: 'Push endpoint must be a valid public HTTPS URL.',
    });
    return;
  }

  const endpointHash = hashPushEndpoint(parsed.data.endpoint);
  const existed = subscriptionStore.delete(endpointHash);
  res.json({
    ok: true,
    removed: existed,
    storageMode: 'memory',
  });
}

pushRouter.delete('/subscribe', handleUnsubscribe);
pushRouter.post('/unsubscribe', handleUnsubscribe);

pushRouter.get('/status', (req, res) => {
  const availability = getPushAvailability();
  const rawEndpoint = typeof req.query.endpoint === 'string' ? req.query.endpoint : '';
  if (!rawEndpoint) {
    res.status(400).json({
      ok: false,
      error: 'Missing endpoint query parameter.',
    });
    return;
  }

  if (!isSafePushEndpoint(rawEndpoint)) {
    res.status(400).json({
      ok: false,
      error: 'Push endpoint must be a valid public HTTPS URL.',
    });
    return;
  }

  const endpointHash = hashPushEndpoint(rawEndpoint);
  const record = subscriptionStore.get(endpointHash);
  if (!record) {
    res.json({
      ok: true,
      available: availability.pushAvailable,
      subscribed: false,
      code: availability.code,
      storageMode: 'memory',
    });
    return;
  }

  res.json({
    ok: true,
    available: availability.pushAvailable,
    subscribed: true,
    id: record.id,
    district: record.district,
    state: record.state,
    minSeverity: record.minSeverity,
    updatedAt: record.updatedAt,
    storageMode: 'memory',
  });
});
