import type { AlertSeverity, WarningRecord } from '../types/warningTypes';

export type PushSeverityThreshold = 'red' | 'orange' | 'yellow';
export type PushChannelMode = 'web-push' | 'browser-notification' | 'unavailable';

export interface WarningPushSubscriptionState {
  enabled: boolean;
  permission: NotificationPermission | 'unsupported';
  channel: PushChannelMode;
  pushAvailable: boolean;
  vapidConfigured: boolean;
  storageMode: 'memory' | null;
  minSeverity: PushSeverityThreshold;
  district: string;
  state: string;
  isSyncing: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
  lastTestSentAt: string | null;
  activeEndpointId: string | null;
}

interface PersistedPushPreference {
  enabled: boolean;
  minSeverity: PushSeverityThreshold;
  district: string;
  state: string;
  activeEndpointId: string | null;
  lastSyncedAt: string | null;
  seenWarningIds: string[];
}

const STORAGE_KEY = 'mausam_district_warning_push_v1';
const MAX_SEEN_WARNING_IDS = 120;

const SEVERITY_RANK: Record<string, number> = {
  red: 3,
  purple: 3,
  orange: 2,
  yellow: 1,
  green: 0,
};

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isBrowser() || typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const clean = base64String.trim();
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function severityMeetsThreshold(
  severity: AlertSeverity | string | undefined,
  threshold: PushSeverityThreshold
): boolean {
  const rank = SEVERITY_RANK[(severity || '').toLowerCase()] ?? 0;
  const minRank = SEVERITY_RANK[threshold] ?? 2;
  return rank >= minRank;
}

function normalizeToken(value: string | undefined | null): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function splitTokens(raw: string): string[] {
  return raw
    .split(/[,;/|]+/)
    .map((part) => normalizeToken(part))
    .filter((part) => part.length >= 2);
}

/**
 * Checks whether an official warning applies to the selected district or state.
 */
export function doesWarningMatchDistrict(
  warning: Pick<WarningRecord, 'state' | 'affectedDistricts' | 'affectedAreaText' | 'subdivision'>,
  district?: string | null,
  state?: string | null
): boolean {
  const targetDistrict = normalizeToken(district);
  const targetState = normalizeToken(state);
  if (!targetDistrict && !targetState) return false;

  const districtEntries = (warning.affectedDistricts || [])
    .flatMap((entry) => splitTokens(entry))
    .filter(Boolean);
  const areaText = normalizeToken(warning.affectedAreaText);
  const subdivisionText = normalizeToken(warning.subdivision);
  const warningState = normalizeToken(warning.state);

  if (targetDistrict) {
    const exactOrPartialDistrictMatch = districtEntries.some(
      (entry) =>
        entry === targetDistrict ||
        entry.includes(targetDistrict) ||
        targetDistrict.includes(entry)
    );
    if (exactOrPartialDistrictMatch) return true;

    if (
      areaText &&
      (areaText.includes(targetDistrict) ||
        areaText.includes('all districts') ||
        areaText.includes('entire state') ||
        areaText.includes('statewide'))
    ) {
      if (!targetState || !warningState || warningState.includes(targetState) || targetState.includes(warningState)) {
        return true;
      }
    }

    if (subdivisionText && (subdivisionText.includes(targetDistrict) || targetDistrict.includes(subdivisionText))) {
      return true;
    }
  }

  // Fallback to state-level match only when warning covers the state broadly (no narrower district list)
  if (
    targetState &&
    warningState &&
    (warningState === targetState ||
      warningState.includes(targetState) ||
      targetState.includes(warningState))
  ) {
    if (!targetDistrict || districtEntries.length === 0) {
      return true;
    }
    if (
      districtEntries.some(
        (entry) =>
          entry.includes('all') ||
          entry.includes('entire') ||
          entry.includes('statewide') ||
          entry.includes('coastal')
      )
    ) {
      return true;
    }
  }

  return false;
}

function readPreference(): PersistedPushPreference {
  if (!isBrowser()) {
    return {
      enabled: false,
      minSeverity: 'orange',
      district: '',
      state: '',
      activeEndpointId: null,
      lastSyncedAt: null,
      seenWarningIds: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        enabled: false,
        minSeverity: 'orange',
        district: '',
        state: '',
        activeEndpointId: null,
        lastSyncedAt: null,
        seenWarningIds: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedPushPreference>;
    const minSeverity: PushSeverityThreshold =
      parsed.minSeverity === 'red' || parsed.minSeverity === 'orange' || parsed.minSeverity === 'yellow'
        ? parsed.minSeverity
        : 'orange';
    return {
      enabled: Boolean(parsed.enabled),
      minSeverity,
      district: typeof parsed.district === 'string' ? parsed.district : '',
      state: typeof parsed.state === 'string' ? parsed.state : '',
      activeEndpointId: typeof parsed.activeEndpointId === 'string' ? parsed.activeEndpointId : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      seenWarningIds: Array.isArray(parsed.seenWarningIds)
        ? parsed.seenWarningIds.filter((id): id is string => typeof id === 'string').slice(-MAX_SEEN_WARNING_IDS)
        : [],
    };
  } catch {
    return {
      enabled: false,
      minSeverity: 'orange',
      district: '',
      state: '',
      activeEndpointId: null,
      lastSyncedAt: null,
      seenWarningIds: [],
    };
  }
}

function writePreference(pref: PersistedPushPreference): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...pref,
        seenWarningIds: pref.seenWarningIds.slice(-MAX_SEEN_WARNING_IDS),
      })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

type StateListener = (state: WarningPushSubscriptionState) => void;

class DistrictWarningPushServiceClass {
  private listeners = new Set<StateListener>();
  private seenWarningIds = new Set<string>();
  private configLoaded = false;
  private vapidPublicKey: string | null = null;
  private state: WarningPushSubscriptionState;

  constructor() {
    const pref = readPreference();
    this.seenWarningIds = new Set(pref.seenWarningIds);
    const permission = getNotificationPermission();
    this.state = {
      enabled: pref.enabled && permission === 'granted',
      permission,
      channel: permission === 'unsupported' ? 'unavailable' : 'browser-notification',
      pushAvailable: false,
      vapidConfigured: false,
      storageMode: null,
      minSeverity: pref.minSeverity,
      district: pref.district,
      state: pref.state,
      isSyncing: false,
      lastError: null,
      lastSyncedAt: pref.lastSyncedAt,
      lastTestSentAt: null,
      activeEndpointId: pref.activeEndpointId,
    };
  }

  private emit(): void {
    const snapshot = { ...this.state };
    this.listeners.forEach((listener) => listener(snapshot));
  }

  private persist(): void {
    writePreference({
      enabled: this.state.enabled,
      minSeverity: this.state.minSeverity,
      district: this.state.district,
      state: this.state.state,
      activeEndpointId: this.state.activeEndpointId,
      lastSyncedAt: this.state.lastSyncedAt,
      seenWarningIds: Array.from(this.seenWarningIds).slice(-MAX_SEEN_WARNING_IDS),
    });
  }

  public getState(): WarningPushSubscriptionState {
    return { ...this.state };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    if (!this.configLoaded) {
      void this.loadServerConfig();
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async loadServerConfig(): Promise<void> {
    if (!isBrowser()) return;
    this.configLoaded = true;
    const permission = getNotificationPermission();
    try {
      const response = await fetch('/api/push/config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        this.state = {
          ...this.state,
          permission,
          pushAvailable: false,
          vapidConfigured: false,
          channel: permission === 'unsupported' ? 'unavailable' : 'browser-notification',
        };
        this.emit();
        return;
      }
      const data = (await response.json()) as {
        available?: boolean;
        pushAvailable?: boolean;
        configured?: boolean;
        publicKey?: string | null;
        storageMode?: 'memory';
      };
      const hasPushManager = 'serviceWorker' in navigator && 'PushManager' in window;
      const serverPushAvailable = Boolean(
        data.pushAvailable ?? data.available ?? data.configured
      );
      const vapidConfigured = Boolean(serverPushAvailable && data.publicKey && hasPushManager);
      this.vapidPublicKey = vapidConfigured ? data.publicKey || null : null;
      this.state = {
        ...this.state,
        permission,
        pushAvailable: serverPushAvailable,
        vapidConfigured,
        storageMode: data.storageMode || null,
        channel:
          permission === 'unsupported'
            ? 'unavailable'
            : vapidConfigured && this.state.activeEndpointId
            ? 'web-push'
            : 'browser-notification',
      };
      this.emit();
    } catch {
      this.state = {
        ...this.state,
        permission,
        pushAvailable: false,
        vapidConfigured: false,
        channel: permission === 'unsupported' ? 'unavailable' : 'browser-notification',
      };
      this.emit();
    }
  }

  private async getActivePushRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (!isBrowser() || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      return null;
    }
    try {
      const existing = await navigator.serviceWorker.getRegistration('/');
      if (existing?.active) return existing;
      return null;
    } catch {
      return null;
    }
  }

  private async syncWebPushSubscription(
    district: string,
    stateName: string,
    minSeverity: PushSeverityThreshold
  ): Promise<{ id: string; syncedAt: string } | null> {
    if (!this.vapidPublicKey) return null;
    const registration = await this.getActivePushRegistration();
    if (!registration) return null;

    let pushSub = await registration.pushManager.getSubscription();
    if (!pushSub) {
      pushSub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(this.vapidPublicKey),
      });
    }

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: pushSub.toJSON(),
        district: district || stateName || 'India',
        state: stateName || '',
        minSeverity,
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error || 'Could not register district push subscription.');
    }

    const data = (await res.json()) as { id?: string; updatedAt?: string };
    return {
      id: data.id || 'registered',
      syncedAt: data.updatedAt || new Date().toISOString(),
    };
  }

  public async enable(
    district: string,
    stateName: string,
    minSeverity: PushSeverityThreshold = this.state.minSeverity
  ): Promise<boolean> {
    if (!isBrowser() || typeof Notification === 'undefined') {
      this.state = {
        ...this.state,
        enabled: false,
        permission: 'unsupported',
        channel: 'unavailable',
        lastError: 'Browser notifications are not supported on this device.',
      };
      this.emit();
      return false;
    }

    this.state = { ...this.state, isSyncing: true, lastError: null };
    this.emit();

    if (!this.configLoaded) {
      await this.loadServerConfig();
    }

    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }

    if (permission !== 'granted') {
      this.state = {
        ...this.state,
        enabled: false,
        isSyncing: false,
        permission,
        lastError:
          permission === 'denied'
            ? 'Notification permission is blocked in your browser settings.'
            : 'Notification permission was not granted.',
      };
      this.persist();
      this.emit();
      return false;
    }

    let channel: PushChannelMode = 'browser-notification';
    let activeEndpointId: string | null = null;
    let lastSyncedAt: string | null = new Date().toISOString();
    let syncError: string | null = null;

    if (this.state.vapidConfigured && this.vapidPublicKey) {
      try {
        const result = await this.syncWebPushSubscription(district, stateName, minSeverity);
        if (result) {
          channel = 'web-push';
          activeEndpointId = result.id;
          lastSyncedAt = result.syncedAt;
        }
      } catch (err) {
        syncError =
          err instanceof Error
            ? err.message
            : 'Background push registration failed; using active-session browser alerts.';
      }
    }

    this.state = {
      ...this.state,
      enabled: true,
      isSyncing: false,
      permission,
      channel,
      minSeverity,
      district: district || stateName || '',
      state: stateName || '',
      activeEndpointId,
      lastSyncedAt,
      lastError: syncError,
    };
    this.persist();
    this.emit();
    return true;
  }

  public async disable(): Promise<void> {
    this.state = { ...this.state, isSyncing: true, lastError: null };
    this.emit();

    try {
      const registration = await this.getActivePushRegistration();
      const pushSub = registration ? await registration.pushManager.getSubscription() : null;
      if (pushSub) {
        const endpoint = pushSub.endpoint;
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        }).catch(() => undefined);
        await pushSub.unsubscribe().catch(() => undefined);
      }
    } catch {
      // Proceed with local unsubscribe even if remote cleanup fails
    }

    this.state = {
      ...this.state,
      enabled: false,
      isSyncing: false,
      activeEndpointId: null,
      channel:
        getNotificationPermission() === 'unsupported' ? 'unavailable' : 'browser-notification',
      lastError: null,
    };
    this.persist();
    this.emit();
  }

  public async setMinSeverity(threshold: PushSeverityThreshold): Promise<void> {
    this.state = { ...this.state, minSeverity: threshold };
    this.persist();
    this.emit();

    if (this.state.enabled && this.state.channel === 'web-push') {
      await this.syncDistrict(this.state.district, this.state.state);
    }
  }

  public async syncDistrict(district: string, stateName: string): Promise<void> {
    const cleanDistrict = (district || '').trim();
    const cleanState = (stateName || '').trim();
    if (
      cleanDistrict === this.state.district &&
      cleanState === this.state.state &&
      !(this.state.enabled && this.state.channel === 'web-push')
    ) {
      return;
    }

    this.state = {
      ...this.state,
      district: cleanDistrict,
      state: cleanState,
    };
    this.persist();
    this.emit();

    if (!this.state.enabled || !this.state.vapidConfigured || !this.vapidPublicKey) {
      return;
    }

    try {
      const result = await this.syncWebPushSubscription(
        cleanDistrict,
        cleanState,
        this.state.minSeverity
      );
      if (result) {
        this.state = {
          ...this.state,
          channel: 'web-push',
          activeEndpointId: result.id,
          lastSyncedAt: result.syncedAt,
          lastError: null,
        };
        this.persist();
        this.emit();
      }
    } catch (err) {
      this.state = {
        ...this.state,
        lastError:
          err instanceof Error
            ? err.message
            : 'Unable to update district push registration.',
      };
      this.emit();
    }
  }

  private showBrowserNotification(title: string, body: string, tag: string): boolean {
    if (!isBrowser() || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return false;
    }
    try {
      const notification = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      return true;
    } catch {
      return false;
    }
  }

  public notifyMatchingWarnings(
    warnings: WarningRecord[],
    district: string,
    stateName: string
  ): number {
    if (!this.state.enabled || getNotificationPermission() !== 'granted' || !Array.isArray(warnings)) {
      return 0;
    }

    let dispatched = 0;
    for (const warning of warnings) {
      if (!warning || !warning.id || this.seenWarningIds.has(warning.id)) continue;
      if (!severityMeetsThreshold(warning.severity, this.state.minSeverity)) continue;
      if (!doesWarningMatchDistrict(warning, district, stateName)) continue;

      const label = district || stateName || warning.state || 'Selected District';
      const title = `IMD ${(warning.severityLabel || warning.severity).toUpperCase()} — ${label}`;
      const body = warning.title || warning.description || 'Severe weather warning active.';
      if (this.showBrowserNotification(title, body.slice(0, 220), `mausam-warn-${warning.id}`)) {
        this.seenWarningIds.add(warning.id);
        dispatched += 1;
      }
    }

    if (dispatched > 0) {
      this.persist();
    }
    return dispatched;
  }

  public sendTestAlert(district: string, stateName: string): boolean {
    if (getNotificationPermission() !== 'granted') {
      this.state = {
        ...this.state,
        lastError: 'Enable notifications first to send a test alert.',
      };
      this.emit();
      return false;
    }

    const label = district || stateName || 'Selected District';
    const sent = this.showBrowserNotification(
      `MAUSAM Test Alert — ${label}`,
      `District warning alerts are active (${this.state.minSeverity.toUpperCase()}+ threshold).`,
      'mausam-district-push-test'
    );
    if (sent) {
      this.state = {
        ...this.state,
        lastTestSentAt: new Date().toISOString(),
        lastError: null,
      };
      this.emit();
    }
    return sent;
  }
}

export const DistrictWarningPushService = new DistrictWarningPushServiceClass();
