/**
 * Server-side runtime capability checks for optional integrations.
 *
 * Strictly non-blocking: evaluating capabilities never throws, never blocks
 * startup or build steps, and never exposes secret environment values (such as
 * VAPID_PRIVATE_KEY) in returned payloads.
 */

export type VapidEnvVar =
  | 'VAPID_PUBLIC_KEY'
  | 'VAPID_PRIVATE_KEY'
  | 'VAPID_SUBJECT';

export interface WebPushCapability {
  available: boolean;
  configured: boolean;
  requiredEnv: readonly VapidEnvVar[];
  publicKeyPresent: boolean;
  privateKeyPresent: boolean;
  subjectPresent: boolean;
  subjectValid: boolean;
  missing: VapidEnvVar[];
  invalid: Array<'VAPID_SUBJECT'>;
  code?: 'PUSH_NOT_CONFIGURED';
  reason: string | null;
}

export interface ServerCapabilities {
  timestamp: string;
  startupBlocked: false;
  webPush: WebPushCapability;
  alerts: {
    inAppAvailable: true;
    localTabNotificationsAvailable: true;
    backgroundWebPushAvailable: boolean;
  };
}

export const VAPID_ENV_VARS: readonly VapidEnvVar[] = [
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
] as const;

export function isValidVapidSubject(rawSubject: string): boolean {
  if (!rawSubject) return false;
  if (rawSubject.startsWith('mailto:')) {
    const email = rawSubject.slice('mailto:'.length).trim();
    return email.includes('@') && !email.includes(' ');
  }
  try {
    const parsed = new URL(rawSubject);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Evaluates optional Web Push (VAPID) capability strictly from env presence
 * and subject URI syntax. Never returns or logs secret values.
 */
export function evaluateWebPushCapability(
  env: Record<string, string | undefined> = process.env
): WebPushCapability {
  const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (env.VAPID_SUBJECT || '').trim();

  const publicKeyPresent = Boolean(publicKey);
  const privateKeyPresent = Boolean(privateKey);
  const subjectPresent = Boolean(subject);
  const subjectValid = subjectPresent ? isValidVapidSubject(subject) : false;

  const missing: VapidEnvVar[] = [];
  if (!publicKeyPresent) missing.push('VAPID_PUBLIC_KEY');
  if (!privateKeyPresent) missing.push('VAPID_PRIVATE_KEY');
  if (!subjectPresent) missing.push('VAPID_SUBJECT');

  const invalid: Array<'VAPID_SUBJECT'> = [];
  if (subjectPresent && !subjectValid) {
    invalid.push('VAPID_SUBJECT');
  }

  const available = missing.length === 0 && invalid.length === 0;
  let reason: string | null = null;
  if (!available) {
    const parts: string[] = [];
    if (missing.length > 0) {
      parts.push(`missing ${missing.join(', ')}`);
    }
    if (invalid.length > 0) {
      parts.push('VAPID_SUBJECT must be a valid mailto: or https:// URI');
    }
    reason = `Background Web Push disabled (${parts.join('; ')}). In-app alerts remain active.`;
  }

  return {
    available,
    configured: available,
    requiredEnv: VAPID_ENV_VARS,
    publicKeyPresent,
    privateKeyPresent,
    subjectPresent,
    subjectValid,
    missing,
    invalid,
    ...(available ? {} : { code: 'PUSH_NOT_CONFIGURED' as const }),
    reason,
  };
}

/**
 * Returns a safe, non-secret snapshot of server runtime capabilities.
 * Guaranteed not to throw when optional environment variables are absent.
 */
export function getServerCapabilities(
  env: Record<string, string | undefined> = process.env
): ServerCapabilities {
  const webPush = evaluateWebPushCapability(env);
  return {
    timestamp: new Date().toISOString(),
    startupBlocked: false,
    webPush,
    alerts: {
      inAppAvailable: true,
      localTabNotificationsAvailable: true,
      backgroundWebPushAvailable: webPush.available,
    },
  };
}
