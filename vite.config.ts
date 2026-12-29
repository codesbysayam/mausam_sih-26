import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isHmrDisabled =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE || process.env.K_REVISION);

  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(isHmrDisabled
        ? [
            {
              name: 'mausam-disable-hmr-client-ws',
              apply: 'serve' as const,
              enforce: 'post' as const,
              transform(code: string, id: string) {
                if (id.includes('vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) {
                  return code
                    .replace(
                      /console\.debug\((['"])\[vite\] connecting\.\.\.\1\);?/,
                      'console.debug("[vite] HMR disabled in preview environment.");'
                    )
                    .replace(
                      /const transport = normalizeModuleRunnerTransport\([\s\S]*?\n\);\n(?=let willUnload = false;)/,
                      'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });\n'
                    );
                }
                return null;
              },
            },
          ]
        : []),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        devOptions: {
          enabled: false,
        },
        includeAssets: [
          'favicon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'MAUSAM — Atmospheric Observatory',
          short_name: 'MAUSAM',
          description:
            'National meteorological observation, Doppler radar nowcasting, disaster warnings, and environmental intelligence for India.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'any',
          theme_color: '#0B0C0D',
          background_color: '#0B0C0D',
          categories: ['weather', 'news', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/sw-freshness.js', '/sw-push.js'],
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/node_modules\//,
            /^\/assets\//,
            /^\/js\//,
            /^\/css\//,
            /^\/sounds\//,
            /\.(js|mjs|css|map|json|png|jpe?g|webp|svg|ico|woff2?|pbf|webmanifest)$/i,
          ],
          runtimeCaching: [
            // CRITICAL: Never cache live telemetry diagnostics, health, postal verification, push subscriptions, or interactive AI/TTS routes
            {
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/api/system') ||
                url.pathname.startsWith('/api/health') ||
                url.pathname.startsWith('/api/pincode') ||
                url.pathname.startsWith('/api/push') ||
                url.pathname.startsWith('/api/tts') ||
                url.pathname.startsWith('/api/ask-mausam') ||
                url.pathname.startsWith('/api/mausam/chat') ||
                url.pathname.startsWith('/api/chat') ||
                url.pathname.startsWith('/api/ai/'),
              handler: 'NetworkOnly',
            },
            // High-volatility warnings & cyclone advisories (10 min max age, HTTP 200 only)
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                (url.pathname.startsWith('/api/warnings') ||
                  url.pathname.startsWith('/api/cyclone')),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'mausam-warnings-api-v2',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 10,
                },
                cacheableResponse: {
                  statuses: [200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }: { response: Response }) => {
                      const stamp = (self as unknown as {
                        mausamStampResponse?: (r: Response, t: string, s: number) => Promise<Response | null>;
                      }).mausamStampResponse;
                      return stamp ? stamp(response, 'warnings', 60 * 10) : response;
                    },
                  },
                ],
              },
            },
            // Doppler radar frame manifests & RainViewer JSON metadata (30 min max age)
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                ((url.hostname.includes('rainviewer.com') && url.pathname.endsWith('.json')) ||
                  (url.pathname === '/api/radar' &&
                    (!url.searchParams.get('mode') ||
                      url.searchParams.get('mode') === 'metadata' ||
                      url.searchParams.get('mode') === 'frames' ||
                      url.searchParams.get('mode') === 'stations'))),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'mausam-radar-frames-v2',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }: { response: Response }) => {
                      const stamp = (self as unknown as {
                        mausamStampResponse?: (r: Response, t: string, s: number) => Promise<Response | null>;
                      }).mausamStampResponse;
                      return stamp ? stamp(response, 'radar-frames', 60 * 30) : response;
                    },
                  },
                ],
              },
            },
            // Doppler radar image tiles (CacheFirst so viewed radar loops play smoothly offline)
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                (url.hostname === 'tilecache.rainviewer.com' ||
                  (url.hostname.endsWith('rainviewer.com') &&
                    (url.pathname.includes('/v2/radar/') || url.pathname.includes('/v2/satellite/')))),
              handler: 'CacheFirst',
              options: {
                cacheName: 'mausam-radar-tiles-v1',
                expiration: {
                  maxEntries: 500,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            // ISRO MOSDAC / IMD INSAT-3D/3DR satellite imagery tiles & status (offline-resilient)
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                (url.hostname === 'mausam.imd.gov.in' && url.pathname.startsWith('/Satellite/') ||
                  url.hostname.endsWith('mosdac.gov.in') &&
                    /\.(png|jpe?g|gif|webp)$/i.test(url.pathname) ||
                  (url.pathname === '/api/radar' && url.searchParams.get('mode') === 'satellite')),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'mausam-mosdac-satellite-v1',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            // Read-only meteorological data: NetworkFirst with 5s timeout & 2h bounded fallback cache (HTTP 200 only)
            {
              urlPattern: ({ url, request }) =>
                request.method === 'GET' &&
                (url.pathname.startsWith('/api/weather') ||
                  url.pathname.startsWith('/api/radar') ||
                  url.pathname.startsWith('/api/agromet') ||
                  url.pathname.startsWith('/api/weather-news') ||
                  url.pathname.startsWith('/api/air-quality') ||
                  url.pathname.startsWith('/api/marine') ||
                  url.pathname.startsWith('/api/stations') ||
                  url.pathname.startsWith('/api/locations') ||
                  url.pathname.startsWith('/api/proxy/open-meteo') ||
                  url.pathname.startsWith('/api/proxy/air-quality')),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'mausam-meteorology-api-v2',
                networkTimeoutSeconds: 5,
                expiration: {
                  maxEntries: 150,
                  maxAgeSeconds: 60 * 60 * 2,
                },
                cacheableResponse: {
                  statuses: [200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }: { response: Response }) => {
                      const stamp = (self as unknown as {
                        mausamStampResponse?: (r: Response, t: string, s: number) => Promise<Response | null>;
                      }).mausamStampResponse;
                      return stamp ? stamp(response, 'weather', 60 * 60 * 2) : response;
                    },
                  },
                ],
              },
            },
            // Direct Open-Meteo fallback endpoints (2h max age)
            {
              urlPattern: /^https:\/\/(api|air-quality-api)\.open-meteo\.com\/v1\//i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'mausam-open-meteo-v2',
                networkTimeoutSeconds: 5,
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 2,
                },
                cacheableResponse: {
                  statuses: [200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }: { response: Response }) => {
                      const stamp = (self as unknown as {
                        mausamStampResponse?: (r: Response, t: string, s: number) => Promise<Response | null>;
                      }).mausamStampResponse;
                      return stamp ? stamp(response, 'open-meteo', 60 * 60 * 2) : response;
                    },
                  },
                ],
              },
            },
            // OpenStreetMap base map tiles for offline cartography continuity
            {
              urlPattern: /^https:\/\/[abc]?\.?tile\.openstreetmap\.org\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'mausam-osm-tiles-v1',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      exclude: ['maplibre-gl'],
    },
    build: {
      rollupOptions: {
        output: {
          experimentalMinChunkSize: 16_000,
          manualChunks(id) {
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify - file watching is disabled to prevent flickering during agent edits.
      hmr: !isHmrDisabled,
      ...(isHmrDisabled ? { ws: false as const } : {}),
      watch: isHmrDisabled ? null : {},
    },
  };
});
