import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { isTemporaryPreviewHost } from '../src/services/offlineCacheService';

// Intercept `virtual:pwa-register` inside Node unit tests so we can exercise
// the real `registerOfflineServiceWorker()` code path without Vite.
const mockLoaderSource = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'virtual:pwa-register') {
    return {
      url: 'virtual-mock:pwa-register',
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'virtual-mock:pwa-register') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export function registerSW(options) {
          const mock = globalThis.__MAUSAM_PWA_MOCK__;
          if (!mock) {
            throw new Error('Missing __MAUSAM_PWA_MOCK__');
          }
          return mock.registerSW(options);
        }
      \`,
    };
  }
  return nextLoad(url, context);
}
`;

register(
  `data:text/javascript;base64,${Buffer.from(mockLoaderSource).toString('base64')}`
);

type MockRegisterOptions = {
  immediate?: boolean;
  onRegisteredSW?: (swUrl: string, registration: unknown) => void;
  onOfflineReady?: () => void;
  onNeedRefresh?: () => void;
  onRegisterError?: (error: unknown) => void;
};

type GlobalMockState = {
  registerSW: (options: MockRegisterOptions) => (reloadPage?: boolean) => Promise<void>;
};

const originalWindow = (globalThis as { window?: unknown }).window;
const originalNavigator = (globalThis as { navigator?: unknown }).navigator;
const originalConsoleInfo = console.info;
const originalConsoleWarn = console.warn;

let caseCounter = 0;

function installBrowserMock(opts: {
  hostname: string;
  registrations?: Array<{ unregister: () => Promise<boolean> }>;
  cacheNames?: string[];
  deletedCaches?: string[];
  registerSWImpl?: GlobalMockState['registerSW'];
}) {
  const deletedCaches = opts.deletedCaches ?? [];
  const registrations = opts.registrations ?? [];

  const mockWindow = {
    location: { hostname: opts.hostname },
    caches: {
      keys: async () => opts.cacheNames ?? [],
      delete: async (name: string) => {
        deletedCaches.push(name);
        return true;
      },
      open: async () => ({
        keys: async () => [],
      }),
    },
  };

  const mockNavigator = {
    serviceWorker: {
      getRegistrations: async () => registrations,
    },
  };

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: mockWindow,
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: mockNavigator,
  });
  (globalThis as unknown as { __MAUSAM_PWA_MOCK__?: GlobalMockState }).__MAUSAM_PWA_MOCK__ = {
    registerSW:
      opts.registerSWImpl ??
      (() => async () => {
        // default noop updater
      }),
  };

  return { deletedCaches };
}

async function importFreshOfflineCacheService() {
  caseCounter += 1;
  return import(`../src/services/offlineCacheService.ts?case=${caseCounter}`);
}

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  }

  if (originalNavigator === undefined) {
    delete (globalThis as { navigator?: unknown }).navigator;
  } else {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: originalNavigator,
    });
  }

  delete (globalThis as unknown as { __MAUSAM_PWA_MOCK__?: GlobalMockState }).__MAUSAM_PWA_MOCK__;
  console.info = originalConsoleInfo;
  console.warn = originalConsoleWarn;
});

describe('vite.config.ts PWA registration configuration', () => {
  it('sets injectRegister to false so manual registration is the single path', () => {
    const viteConfig = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
    assert.match(viteConfig, /injectRegister:\s*false\b/);
    assert.doesNotMatch(viteConfig, /injectRegister:\s*'auto'/);
    assert.match(viteConfig, /VitePWA\(/);
    assert.match(viteConfig, /workbox:\s*\{/);
    assert.match(viteConfig, /runtimeCaching:\s*\[/);
  });
});

describe('isTemporaryPreviewHost', () => {
  it('identifies local dev and *.run.app hosts as temporary preview origins', () => {
    assert.equal(isTemporaryPreviewHost('ais-dev-abc.asia-southeast1.run.app'), true);
    assert.equal(isTemporaryPreviewHost('preview-project.run.app'), true);
    assert.equal(isTemporaryPreviewHost('AIS-DEV-UPPER.ASIA-SOUTHEAST1.RUN.APP'), true);
    assert.equal(isTemporaryPreviewHost('localhost'), true);
    assert.equal(isTemporaryPreviewHost('127.0.0.1'), true);
    assert.equal(isTemporaryPreviewHost('0.0.0.0'), true);
  });

  it('keeps canonical production domains eligible for PWA registration', () => {
    assert.equal(isTemporaryPreviewHost('mausamgovt.vercel.app'), false);
    assert.equal(isTemporaryPreviewHost('www.your-custom-domain.example'), false);
    assert.equal(isTemporaryPreviewHost('mausam-run.app'), false);
  });
});

describe('registerOfflineServiceWorker behavior', () => {
  it('never calls registerSW on *.run.app, unregisters stale workers, and deletes only workbox-precache caches', async () => {
    let registerCalls = 0;
    let unregisterCalls = 0;

    const { deletedCaches } = installBrowserMock({
      hostname: 'ais-dev-abc.asia-southeast1.run.app',
      registrations: [
        {
          unregister: async () => {
            unregisterCalls += 1;
            return true;
          },
        },
      ],
      cacheNames: [
        'workbox-precache-v2-https://ais-dev-abc.asia-southeast1.run.app/',
        'mausam-meteorology-api-v2',
        'mausam-warnings-api-v2',
      ],
      registerSWImpl: () => {
        registerCalls += 1;
        return async () => {};
      },
    });

    const mod = await importFreshOfflineCacheService();
    await mod.registerOfflineServiceWorker();

    assert.equal(registerCalls, 0);
    assert.equal(unregisterCalls, 1);
    assert.deepEqual(deletedCaches, [
      'workbox-precache-v2-https://ais-dev-abc.asia-southeast1.run.app/',
    ]);
    assert.equal(mod.getOfflineCacheState().registered, false);
    assert.equal(mod.getOfflineCacheState().offlineReady, false);
    assert.equal(mod.getOfflineCacheState().updateAvailable, false);
  });

  it('registers once on a production domain and ignores duplicate calls', async () => {
    let registerCalls = 0;
    let unregisterCalls = 0;

    installBrowserMock({
      hostname: 'mausamgovt.vercel.app',
      registrations: [
        {
          unregister: async () => {
            unregisterCalls += 1;
            return true;
          },
        },
      ],
      registerSWImpl: (options) => {
        registerCalls += 1;
        assert.equal(options.immediate, true);
        options.onRegisteredSW?.('/sw.js', {});
        options.onOfflineReady?.();
        return async () => {};
      },
    });

    const mod = await importFreshOfflineCacheService();
    await mod.registerOfflineServiceWorker();
    await mod.registerOfflineServiceWorker();

    assert.equal(registerCalls, 1);
    assert.equal(unregisterCalls, 0);
    assert.equal(mod.getOfflineCacheState().registered, true);
    assert.equal(mod.getOfflineCacheState().offlineReady, true);
  });

  it('handles HTTP 429 cleanly without retrying or throwing', async () => {
    let registerCalls = 0;
    const infoLogs: string[] = [];
    const warnLogs: unknown[][] = [];

    console.info = (...args: unknown[]) => {
      infoLogs.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warnLogs.push(args);
    };

    installBrowserMock({
      hostname: 'mausamgovt.vercel.app',
      registerSWImpl: (options) => {
        registerCalls += 1;
        options.onRegisterError?.(
          new TypeError(
            "Failed to register a ServiceWorker for scope ('https://mausamgovt.vercel.app/') with script ('https://mausamgovt.vercel.app/sw.js'): A bad HTTP response code (429) was received when fetching the script."
          )
        );
        return async () => {};
      },
    });

    const mod = await importFreshOfflineCacheService();
    await assert.doesNotReject(() => mod.registerOfflineServiceWorker());
    await assert.doesNotReject(() => mod.registerOfflineServiceWorker());

    assert.equal(registerCalls, 1);
    assert.equal(mod.getOfflineCacheState().registered, false);
    assert.equal(mod.getOfflineCacheState().offlineReady, false);
    assert.ok(
      infoLogs.some((line) => line.includes('temporarily rate-limited')),
      'expected friendly info log for 429 rate-limit'
    );
    assert.equal(warnLogs.length, 0, '429 should not emit a noisy console.warn');
  });

  it('does not throw or block app startup when PWA registration throws synchronously', async () => {
    const infoLogs: string[] = [];
    console.info = (...args: unknown[]) => {
      infoLogs.push(args.map(String).join(' '));
    };

    installBrowserMock({
      hostname: 'www.your-custom-domain.example',
      registerSWImpl: () => {
        throw new Error('Registration blocked by browser policy');
      },
    });

    const mod = await importFreshOfflineCacheService();
    await assert.doesNotReject(() => mod.registerOfflineServiceWorker());

    assert.equal(mod.getOfflineCacheState().registered, false);
    assert.equal(mod.getOfflineCacheState().offlineReady, false);
    assert.ok(infoLogs.some((line) => line.includes('unavailable in this runtime')));
  });
});
