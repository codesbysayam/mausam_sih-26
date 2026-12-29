import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import systemHandler from '../api/system';
import {
  evaluateWebPushCapability,
  getServerCapabilities,
  isValidVapidSubject,
} from '../server/core/serverCapabilities';

interface MockResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  setHeader: (key: string, value: string) => void;
  status: (code: number) => MockResponse;
  end: (payload: string) => void;
  json: (data: unknown) => void;
}

function createMockRes(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(key: string, value: string) {
      res.headers[key.toLowerCase()] = String(value);
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    end(payload: string) {
      res.body = payload;
    },
    json(data: unknown) {
      res.body = JSON.stringify(data);
    },
  };
  return res;
}

describe('Server-side VAPID Web Push capabilities check', () => {
  const prevPublic = process.env.VAPID_PUBLIC_KEY;
  const prevPrivate = process.env.VAPID_PRIVATE_KEY;
  const prevSubject = process.env.VAPID_SUBJECT;

  afterEach(() => {
    if (prevPublic === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = prevPublic;
    if (prevPrivate === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = prevPrivate;
    if (prevSubject === undefined) delete process.env.VAPID_SUBJECT;
    else process.env.VAPID_SUBJECT = prevSubject;
  });

  it('validates VAPID_SUBJECT strictly as mailto: or https:// URI', () => {
    assert.equal(isValidVapidSubject('mailto:alerts@example.org'), true);
    assert.equal(isValidVapidSubject('https://mausam.example.org'), true);
    assert.equal(isValidVapidSubject('https://mausam.example.org/alerts'), true);
    assert.equal(isValidVapidSubject(''), false);
    assert.equal(isValidVapidSubject('http://insecure.example.org'), false);
    assert.equal(isValidVapidSubject('mailto:not-an-email'), false);
    assert.equal(isValidVapidSubject('mailto:bad address@example.org'), false);
    assert.equal(isValidVapidSubject('plain-string'), false);
  });

  it('reports unavailable cleanly without throwing when all VAPID vars are missing or blank', () => {
    const empty = evaluateWebPushCapability({});
    assert.equal(empty.available, false);
    assert.equal(empty.configured, false);
    assert.equal(empty.publicKeyPresent, false);
    assert.equal(empty.privateKeyPresent, false);
    assert.equal(empty.subjectPresent, false);
    assert.equal(empty.subjectValid, false);
    assert.deepEqual(empty.missing, ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']);
    assert.deepEqual(empty.invalid, []);
    assert.equal(empty.code, 'PUSH_NOT_CONFIGURED');
    assert.ok(empty.reason?.includes('In-app alerts remain active'));

    const blank = evaluateWebPushCapability({
      VAPID_PUBLIC_KEY: '   ',
      VAPID_PRIVATE_KEY: '\t',
      VAPID_SUBJECT: '',
    });
    assert.equal(blank.available, false);
    assert.deepEqual(blank.missing, ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']);
  });

  it('identifies partial and invalid VAPID configurations without throwing', () => {
    const onlyPub = evaluateWebPushCapability({ VAPID_PUBLIC_KEY: 'pub-key' });
    assert.equal(onlyPub.available, false);
    assert.equal(onlyPub.publicKeyPresent, true);
    assert.deepEqual(onlyPub.missing, ['VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']);

    const badSubject = evaluateWebPushCapability({
      VAPID_PUBLIC_KEY: 'pub-key',
      VAPID_PRIVATE_KEY: 'priv-key',
      VAPID_SUBJECT: 'http://not-https.example',
    });
    assert.equal(badSubject.available, false);
    assert.equal(badSubject.subjectPresent, true);
    assert.equal(badSubject.subjectValid, false);
    assert.deepEqual(badSubject.missing, []);
    assert.deepEqual(badSubject.invalid, ['VAPID_SUBJECT']);
    assert.equal(badSubject.code, 'PUSH_NOT_CONFIGURED');
  });

  it('reports available=true for complete valid VAPID config and never leaks secret values', () => {
    const secretPrivate = 'super-secret-vapid-private-key-987654';
    const capabilities = getServerCapabilities({
      VAPID_PUBLIC_KEY: 'public-vapid-key-value-123',
      VAPID_PRIVATE_KEY: secretPrivate,
      VAPID_SUBJECT: 'mailto:ops@example.org',
    });

    assert.equal(capabilities.startupBlocked, false);
    assert.equal(capabilities.webPush.available, true);
    assert.equal(capabilities.webPush.configured, true);
    assert.deepEqual(capabilities.webPush.missing, []);
    assert.deepEqual(capabilities.webPush.invalid, []);
    assert.equal(capabilities.webPush.code, undefined);
    assert.equal(capabilities.webPush.reason, null);
    assert.deepEqual(capabilities.alerts, {
      inAppAvailable: true,
      localTabNotificationsAvailable: true,
      backgroundWebPushAvailable: true,
    });

    const serialized = JSON.stringify(capabilities);
    assert.equal(serialized.includes(secretPrivate), false);
    assert.equal(serialized.includes('public-vapid-key-value-123'), false);
    assert.equal(serialized.includes('ops@example.org'), false);
  });

  it('serves /api/system?mode=capabilities and /api/system/capabilities with HTTP 200 and no-store when VAPID is absent', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;

    const queryRes = createMockRes();
    await systemHandler(
      { method: 'GET', url: '/api/system?mode=capabilities', query: { mode: 'capabilities' } },
      queryRes
    );
    assert.equal(queryRes.statusCode, 200);
    assert.ok(queryRes.headers['cache-control']?.includes('no-store'));
    const queryJson = JSON.parse(queryRes.body);
    assert.equal(queryJson.startupBlocked, false);
    assert.equal(queryJson.webPush.available, false);
    assert.equal(queryJson.webPush.code, 'PUSH_NOT_CONFIGURED');
    assert.equal(queryJson.alerts.inAppAvailable, true);
    assert.equal(queryJson.alerts.backgroundWebPushAvailable, false);

    // Path suffix detection with secret set must still redact VAPID_PRIVATE_KEY
    const secretVal = 'endpoint-secret-vapid-private-xyz';
    process.env.VAPID_PUBLIC_KEY = 'endpoint-public-vapid-xyz';
    process.env.VAPID_PRIVATE_KEY = secretVal;
    process.env.VAPID_SUBJECT = 'https://mausam.example.org';

    const pathRes = createMockRes();
    await systemHandler({ method: 'GET', url: '/api/system/capabilities' }, pathRes);
    assert.equal(pathRes.statusCode, 200);
    assert.ok(pathRes.headers['cache-control']?.includes('no-store'));
    assert.equal(pathRes.body.includes(secretVal), false);
    const pathJson = JSON.parse(pathRes.body);
    assert.equal(pathJson.webPush.available, true);
    assert.equal(pathJson.alerts.backgroundWebPushAvailable, true);

    const postRes = createMockRes();
    await systemHandler({ method: 'POST', url: '/api/system/capabilities' }, postRes);
    assert.equal(postRes.statusCode, 405);
  });

  it('mounts /api/system/capabilities and non-blocking startup check in server.ts', () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    assert.ok(serverSrc.includes("'/api/system/capabilities'"));
    assert.ok(serverSrc.includes("mode: 'capabilities'"));
    assert.ok(serverSrc.includes('getPushAvailability()'));
  });
});
