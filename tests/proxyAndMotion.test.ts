import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  OfficialTelemetryGateway,
  redactSecrets,
  resolveCpcbConfig,
} from '../src/services/weather/officialProxyGateway';
import {
  MAUSAM_MOTION,
  MAUSAM_MOTION_BREAKPOINTS,
  getResponsiveMotionProfile,
  classifyWeatherAtmosphere,
} from '../src/motion/tokens';
import {
  MAUSAM_RADAR_BUFFER_A_LAYER,
  MAUSAM_RADAR_BUFFER_A_SOURCE,
  MAUSAM_RADAR_BUFFER_B_LAYER,
  MAUSAM_RADAR_BUFFER_B_SOURCE,
  computeRadarCrossfadeDuration,
  createMapLibreRadarCrossfadeController,
} from '../src/utils/radarCrossfadeController';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('OfficialTelemetryGateway — IMD & CPCB Proxy Fallback Abstraction', () => {
  it('automatically switches to Open-Meteo proxy when IMD is unconfigured', async () => {
    const gw = new OfficialTelemetryGateway();
    let requestedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      return makeJsonResponse(200, {
        current: {
          temperature_2m: 30.2,
          relative_humidity_2m: 72,
          wind_speed_10m: 11.4,
          precipitation: 0,
          surface_pressure: 1009,
          time: '2026-11-22T12:00',
        },
      });
    };

    const result = await gw.fetchWeatherWithFallback(20.2961, 85.8245, {
      deps: {
        env: {},
        fetchImpl: mockFetch,
        proxyBaseUrl: 'http://localhost:3000',
      },
    });

    assert.equal(result.meta.primaryProvider, 'IMD');
    assert.equal(result.meta.providerUsed, 'OPEN_METEO_PROXY');
    assert.equal(result.meta.fallbackUsed, true);
    assert.equal(result.meta.fallbackReason, 'UNCONFIGURED');
    assert.equal(result.current?.temperatureC, 30.2);
    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0].includes('/api/proxy/open-meteo'));
  });

  it('tracks auth cooldown circuit breaker state cleanly via markAuthFailure and clearCooldown', () => {
    const gw = new OfficialTelemetryGateway({ authCooldownMs: 60_000 });
    const nowMs = 1_700_000_000_000;

    assert.equal(gw.isAuthCooldownActive('IMD', nowMs), false);
    gw.markAuthFailure('IMD', 403, nowMs);
    assert.equal(gw.isAuthCooldownActive('IMD', nowMs + 10_000), true);
    assert.equal(gw.getCircuitStatus(nowMs + 10_000).IMD.httpStatus, 403);
    assert.equal(gw.isAuthCooldownActive('IMD', nowMs + 61_000), false);
    gw.clearCooldown();
    assert.equal(gw.isAuthCooldownActive('IMD', nowMs), false);
  });

  it('switches CPCB requests to public Open-Meteo Air Quality proxy in keyless mode', async () => {
    const gw = new OfficialTelemetryGateway({ authCooldownMs: 60_000 });
    const nowMs = 1_700_000_000_000;
    const requestedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      return makeJsonResponse(200, {
        current: {
          us_aqi: 92,
          pm2_5: 31.4,
          pm10: 58.2,
          nitrogen_dioxide: 14.1,
          sulphur_dioxide: 6.3,
          carbon_monoxide: 410,
          ozone: 42.5,
          time: '2026-11-22T12:00',
        },
      });
    };

    const result = await gw.fetchAqiWithFallback(28.6139, 77.209, {
      deps: {
        env: {},
        fetchImpl: mockFetch,
        now: () => nowMs,
        proxyBaseUrl: 'http://localhost:3000',
      },
    });

    assert.equal(result.available, true);
    assert.equal(result.meta.primaryProvider, 'CPCB');
    assert.equal(result.meta.providerUsed, 'OPEN_METEO_PROXY');
    assert.equal(result.meta.fallbackUsed, true);
    assert.equal(result.meta.fallbackReason, 'UNCONFIGURED');
    assert.equal(result.data?.aqi, 92);
    assert.equal(result.data?.pm25, 31.4);
    assert.equal(result.data?.scale, 'US_EPA_AQI');
    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0].includes('/api/proxy/air-quality'));
  });

  it('keeps optional direct CPCB integration disabled by default and redacts secrets from logs', () => {
    const cfg = resolveCpcbConfig({});
    assert.equal(cfg.enabled, false);

    const sanitized = redactSecrets(
      'Failed connecting with key live-secret-token and bearer abcdef123456',
      ['live-secret-token', 'abcdef123456']
    );
    assert.ok(!sanitized.includes('live-secret-token'));
    assert.ok(!sanitized.includes('abcdef123456'));
    assert.ok(sanitized.includes('[REDACTED]'));
  });
});

describe('Motion Architecture — Unified Tokens, Capability Tiers & Atmosphere Classifier', () => {
  it('exposes consistent centralized MAUSAM_MOTION tokens and breakpoints', () => {
    assert.ok(MAUSAM_MOTION.duration.fast < MAUSAM_MOTION.duration.normal);
    assert.ok(MAUSAM_MOTION.duration.normal < MAUSAM_MOTION.duration.reveal);
    assert.equal(MAUSAM_MOTION.ease.out.length, 4);
    assert.equal(MAUSAM_MOTION_BREAKPOINTS.reducedMotion, '(prefers-reduced-motion: reduce)');
  });

  it('disables all decorative, pointer, GSAP, and Three.js motion when reducedMotion is requested', () => {
    const profile = getResponsiveMotionProfile(1600, true, false);
    assert.equal(profile.reducedMotion, true);
    assert.equal(profile.allowParallax, false);
    assert.equal(profile.allowMagnetic, false);
    assert.equal(profile.allowDesktopCursor, false);
    assert.equal(profile.allowGsapStorytelling, false);
    assert.equal(profile.allowThreeJsAmbient, false);
    assert.equal(profile.ambientIntensity, 'static');
    assert.equal(profile.durationScale, 0);
  });

  it('scales motion responsibly across all 6 capability tiers (high-desktop, standard-laptop, tablet, mobile, low-capability, projector-tv)', () => {
    const highDesktop = getResponsiveMotionProfile(1440, false, false);
    const laptop = getResponsiveMotionProfile(1280, false, false);
    const tablet = getResponsiveMotionProfile(820, false, true);
    const mobile = getResponsiveMotionProfile(390, false, true);
    const lowCap = getResponsiveMotionProfile(1440, false, false, 'standard', true);
    const tv = getResponsiveMotionProfile(1920, false, false, 'tv');

    assert.equal(highDesktop.tier, 'desktop');
    assert.equal(highDesktop.capabilityTier, 'high-desktop');
    assert.equal(highDesktop.allowParallax, true);
    assert.equal(highDesktop.allowDesktopCursor, true);
    assert.equal(highDesktop.allowGsapStorytelling, true);
    assert.equal(highDesktop.allowThreeJsAmbient, true);
    assert.equal(highDesktop.ambientIntensity, 'full');

    assert.equal(laptop.capabilityTier, 'standard-laptop');
    assert.equal(laptop.allowDesktopCursor, true);
    assert.equal(laptop.allowGsapStorytelling, true);
    assert.equal(laptop.allowThreeJsAmbient, false);
    assert.equal(laptop.ambientIntensity, 'subtle');

    assert.equal(tablet.tier, 'tablet');
    assert.equal(tablet.capabilityTier, 'tablet');
    assert.equal(tablet.allowParallax, false);
    assert.equal(tablet.allowDesktopCursor, false);
    assert.equal(tablet.allowGsapStorytelling, false);
    assert.equal(tablet.allowThreeJsAmbient, false);
    assert.equal(tablet.ambientIntensity, 'subtle');

    assert.equal(mobile.tier, 'mobile');
    assert.equal(mobile.capabilityTier, 'mobile');
    assert.equal(mobile.allowHoverLift, false);
    assert.equal(mobile.allowDesktopCursor, false);
    assert.equal(mobile.allowGsapStorytelling, false);
    assert.equal(mobile.allowThreeJsAmbient, false);
    assert.equal(mobile.ambientIntensity, 'static');

    assert.equal(lowCap.capabilityTier, 'low-capability');
    assert.equal(lowCap.allowParallax, false);
    assert.equal(lowCap.allowDesktopCursor, false);
    assert.equal(lowCap.allowGsapStorytelling, false);
    assert.equal(lowCap.allowThreeJsAmbient, false);
    assert.equal(lowCap.ambientIntensity, 'static');

    assert.equal(tv.capabilityTier, 'projector-tv');
    assert.equal(tv.allowDesktopCursor, false);
    assert.equal(tv.allowParallax, false);
    assert.equal(tv.allowThreeJsAmbient, false);
  });

  it('classifies meteorological condition strings into deterministic atmosphere moods', () => {
    assert.equal(classifyWeatherAtmosphere('Severe Thunderstorm with Lightning', true), 'THUNDERSTORM');
    assert.equal(classifyWeatherAtmosphere('Heavy Monsoon Rain Showers', true), 'RAIN');
    assert.equal(classifyWeatherAtmosphere('Dense Fog & Mist', false), 'FOG');
    assert.equal(classifyWeatherAtmosphere('Light Snowfall', true), 'SNOW');
    assert.equal(classifyWeatherAtmosphere('Overcast Skies', true), 'CLOUDY');
    assert.equal(classifyWeatherAtmosphere('Clear Sky', true), 'CLEAR_DAY');
    assert.equal(classifyWeatherAtmosphere('Clear Sky', false), 'CLEAR_NIGHT');
  });
});

describe('Map Watermark & Attribution Removal Integrity', () => {
  const root = process.cwd();

  it('disables Leaflet attributionControl on all 7 Leaflet map components', () => {
    const reactLeafletFiles = [
      'src/components/map/MausamMap.tsx',
      'src/components/warnings/NationalWarningMap.tsx',
      'src/components/home/HomeRadarPreview.tsx',
      'src/components/radar/DopplerRadarViewer.tsx',
    ];
    for (const rel of reactLeafletFiles) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.ok(
        content.includes('attributionControl={false}'),
        `${rel} must set attributionControl={false} on MapContainer`
      );
    }

    const imperativeLeafletFiles = [
      'src/components/weather/CoastalMarineSection.tsx',
      'src/components/agromet/AgrometRegionalMap.tsx',
      'src/components/cyclone/CycloneTrackMap.tsx',
    ];
    for (const rel of imperativeLeafletFiles) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.ok(
        content.includes('attributionControl: false'),
        `${rel} must set attributionControl: false in L.map(...)`
      );
      assert.ok(
        !content.includes('attributionControl: true'),
        `${rel} must not enable attributionControl: true`
      );
    }
  });

  it('hides Leaflet and MapLibre attribution controls in CSS and removes floating GlobalWorldMap watermark', () => {
    const mausamCss = fs.readFileSync(path.join(root, 'src/styles/mausam.css'), 'utf8');
    const globalMapCss = fs.readFileSync(path.join(root, 'src/styles/global-map.css'), 'utf8');
    const globalMapTsx = fs.readFileSync(path.join(root, 'src/components/map/GlobalWorldMap.tsx'), 'utf8');

    assert.ok(mausamCss.includes('.leaflet-control-attribution'));
    assert.ok(mausamCss.includes('display: none !important'));
    assert.ok(globalMapCss.includes('.maplibregl-ctrl-attrib'));
    assert.ok(!globalMapTsx.includes('© OpenFreeMap · © OpenMapTiles · © OpenStreetMap'));
  });
});

function createMockMapLibreForCrossfade() {
  const sources = new Map<string, { tiles: string[]; setTilesCalls: string[][] }>();
  const layers = new Map<
    string,
    { visibility: string; opacity: number; source: string }
  >();
  let addSourceCalls = 0;
  let addLayerCalls = 0;
  let removeLayerCalls = 0;
  let removeSourceCalls = 0;

  const map = {
    getSource(id: string) {
      const entry = sources.get(id);
      if (!entry) return undefined;
      return {
        setTiles(nextTiles: string[]) {
          entry.tiles = nextTiles;
          entry.setTilesCalls.push(nextTiles);
        },
      };
    },
    addSource(id: string, spec: { tiles: string[] }) {
      addSourceCalls += 1;
      sources.set(id, { tiles: spec.tiles, setTilesCalls: [] });
    },
    removeSource(id: string) {
      removeSourceCalls += 1;
      sources.delete(id);
    },
    getLayer(id: string) {
      return layers.get(id);
    },
    addLayer(spec: {
      id: string;
      source: string;
      layout?: { visibility?: string };
      paint?: { 'raster-opacity'?: number };
    }) {
      addLayerCalls += 1;
      layers.set(spec.id, {
        visibility: spec.layout?.visibility ?? 'visible',
        opacity: spec.paint?.['raster-opacity'] ?? 0,
        source: spec.source,
      });
    },
    removeLayer(id: string) {
      removeLayerCalls += 1;
      layers.delete(id);
    },
    setLayoutProperty(id: string, prop: string, val: string) {
      const layer = layers.get(id);
      if (layer && prop === 'visibility') {
        layer.visibility = val;
      }
    },
    setPaintProperty(id: string, prop: string, val: number) {
      const layer = layers.get(id);
      if (layer && prop === 'raster-opacity') {
        layer.opacity = val;
      }
    },
  };

  return {
    map: map as unknown as Parameters<typeof createMapLibreRadarCrossfadeController>[0],
    sources,
    layers,
    stats: () => ({ addSourceCalls, addLayerCalls, removeLayerCalls, removeSourceCalls }),
  };
}

describe('GSAP Timestamp-Synchronized Radar Crossfade Engine & HeroSection Choreography', () => {
  it('scales crossfade duration inversely with playback speed and returns 0 under reducedMotion', () => {
    assert.equal(computeRadarCrossfadeDuration(1, true), 0);
    assert.equal(computeRadarCrossfadeDuration(2, true), 0);

    const slow = computeRadarCrossfadeDuration(0.5, false);
    const normal = computeRadarCrossfadeDuration(1, false);
    const fast = computeRadarCrossfadeDuration(2, false);

    assert.ok(slow > normal, `expected 0.5x (${slow}) > 1x (${normal})`);
    assert.ok(normal > fast, `expected 1x (${normal}) > 2x (${fast})`);
    assert.ok(fast >= 0.14 && slow <= 0.38);
  });

  it('alternates double-buffered A/B raster layers in-place via setTiles() and locks each frame to its timestamp without recreating layers', () => {
    const mock = createMockMapLibreForCrossfade();
    const controller = createMapLibreRadarCrossfadeController(mock.map);
    const syncedTimestamps: Array<number | string | null> = [];

    // Frame 1 -> mounts Buffer A instantaneously under reducedMotion
    const s1 = controller.syncFrame({
      visible: true,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700000000/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700000000,
      opacity: 0.72,
      reducedMotion: true,
      onFrameSynced: (ts) => syncedTimestamps.push(ts),
    });

    assert.equal(s1.activeBuffer, 'a');
    assert.equal(s1.activeTimestamp, 1700000000);
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_A_LAYER)?.opacity, 0.72);
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_A_LAYER)?.visibility, 'visible');

    // Frame 2 -> mounts Buffer B and fades out Buffer A
    const s2 = controller.syncFrame({
      visible: true,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700000600/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700000600,
      opacity: 0.72,
      reducedMotion: true,
      onFrameSynced: (ts) => syncedTimestamps.push(ts),
    });

    assert.equal(s2.activeBuffer, 'b');
    assert.equal(s2.activeTimestamp, 1700000600);
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_B_LAYER)?.opacity, 0.72);
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_A_LAYER)?.visibility, 'none');

    // Frame 3 -> reuses Buffer A via setTiles() with ZERO layer/source removal or recreation
    const s3 = controller.syncFrame({
      visible: true,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700001200/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700001200,
      opacity: 0.72,
      reducedMotion: true,
      onFrameSynced: (ts) => syncedTimestamps.push(ts),
    });

    assert.equal(s3.activeBuffer, 'a');
    assert.equal(s3.activeTimestamp, 1700001200);
    assert.equal(mock.sources.get(MAUSAM_RADAR_BUFFER_A_SOURCE)?.setTilesCalls.length, 1);
    assert.equal(mock.sources.get(MAUSAM_RADAR_BUFFER_B_SOURCE)?.tiles[0].includes('1700000600'), true);
    assert.deepEqual(syncedTimestamps, [1700000000, 1700000600, 1700001200]);

    const stats = mock.stats();
    assert.equal(stats.addSourceCalls, 2);
    assert.equal(stats.addLayerCalls, 2);
    assert.equal(stats.removeLayerCalls, 0);
    assert.equal(stats.removeSourceCalls, 0);

    // Hiding radar clears visibility and opacity on both buffers cleanly
    const hidden = controller.syncFrame({
      visible: false,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700001200/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700001200,
      opacity: 0.72,
      reducedMotion: true,
    });
    assert.equal(hidden.visible, false);
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_A_LAYER)?.visibility, 'none');
    assert.equal(mock.layers.get(MAUSAM_RADAR_BUFFER_B_LAYER)?.visibility, 'none');

    controller.dispose();
  });

  it('starts an animated GSAP crossfade when reducedMotion is false and cancels superseded tweens on rapid scrub', () => {
    const mock = createMockMapLibreForCrossfade();
    const controller = createMapLibreRadarCrossfadeController(mock.map);

    const first = controller.syncFrame({
      visible: true,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700000000/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700000000,
      opacity: 0.7,
      playbackSpeed: 1,
      reducedMotion: false,
    });
    assert.equal(first.isTransitioning, true);
    assert.equal(first.activeTimestamp, 1700000000);

    // Rapid scrub before tween finishes must advance activeTimestamp cleanly without creating extra layers
    const scrubbed = controller.syncFrame({
      visible: true,
      tileUrl: 'https://tilecache.rainviewer.com/v2/radar/1700001800/256/{z}/{x}/{y}/2/1_1.png',
      frameTimestamp: 1700001800,
      opacity: 0.7,
      playbackSpeed: 2,
      reducedMotion: false,
    });
    assert.equal(scrubbed.activeBuffer, 'b');
    assert.equal(scrubbed.activeTimestamp, 1700001800);
    assert.equal(scrubbed.isTransitioning, true);

    controller.dispose();
    assert.equal(controller.getState().isTransitioning, false);
  });

  it('enforces HeroSection masked heading reveal, staggered MausamReveal metrics, and GSAP crossfade wiring across radar maps', () => {
    const root = process.cwd();
    const heroTsx = fs.readFileSync(path.join(root, 'src/components/home/HomeAtmosphericHero.tsx'), 'utf8');
    const pageHeaderTsx = fs.readFileSync(path.join(root, 'src/components/ui/ObservatoryPrimitives.tsx'), 'utf8');
    const globalMapTsx = fs.readFileSync(path.join(root, 'src/components/map/GlobalWorldMap.tsx'), 'utf8');
    const homeRadarTsx = fs.readFileSync(path.join(root, 'src/components/home/HomeRadarPreview.tsx'), 'utf8');
    const mausamMapTsx = fs.readFileSync(path.join(root, 'src/components/map/MausamMap.tsx'), 'utf8');

    assert.ok(heroTsx.includes('MausamMaskHeadline'), 'HomeAtmosphericHero must reveal heading with MausamMaskHeadline');
    assert.ok(heroTsx.includes('<MausamReveal'), 'HomeAtmosphericHero must stagger supporting atmospheric metrics with MausamReveal');
    assert.ok(heroTsx.includes('export const HeroSection = HomeAtmosphericHero'), 'HeroSection alias must be exported');
    assert.ok(pageHeaderTsx.includes('MausamMaskHeadline'), 'PageHeader must reveal display title with MausamMaskHeadline');

    assert.ok(globalMapTsx.includes('createMapLibreRadarCrossfadeController'), 'GlobalWorldMap must use GSAP MapLibre radar crossfade controller');
    assert.ok(homeRadarTsx.includes('<LeafletRadarCrossfadeLayer'), 'HomeRadarPreview must use persistent GSAP LeafletRadarCrossfadeLayer');
    assert.ok(!homeRadarTsx.includes('key={`home-radar-'), 'HomeRadarPreview must not remount TileLayer per radar frame');
    assert.ok(mausamMapTsx.includes('<LeafletRadarCrossfadeLayer'), 'MausamMap must use persistent GSAP LeafletRadarCrossfadeLayer');
    assert.ok(!mausamMapTsx.includes('key={`radar-tile-'), 'MausamMap must not remount TileLayer per radar frame');
  });
});


