import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { MAUSAM_RUNTIME_CONFIG, MausamAssistantService } from './lib/providers/ai';
import { imdRouter } from './server/routes/imdRoutes';
import { authoritativeRouter } from './server/routes/authoritativeRoutes';
import { realMausamRouter } from './server/routes/realMausamRoutes';
import { warningsRouter } from './server/routes/warningsRoute';
import { multiSourceRouter } from './server/routes/multiSourceRoutes';
import { unifiedApiRouter } from './server/routes/unifiedApiRoutes';
import { weatherNewsRouter } from './server/routes/weatherNewsRoute';
import { agrometImdRouter } from './server/routes/agrometImdRoute';
import { geocodeRouter } from './server/routes/geocodeRoutes';
import { pincodeRouter } from './server/routes/pincodeRoutes';
import { getPushAvailability, pushRouter } from './server/routes/pushRoutes';
import weatherHandler from './api/weather';
import googleWeatherHandler from './api/weather/google';
import googleGeocodeHandler from './api/geocode/google';
import warningsHandler from './api/warnings';
import radarHandler from './api/radar';
import systemHandler from './api/system';
import aiHandler from './api/ai';
import cycloneHandler from './api/cyclone';
import nwpHandler from './api/nwp';
import gefsHandler from './api/nwp/gefs';
import {
  buildMausamSystemInstruction,
  generateMausamGroundedFallback,
  MausamAIContextPayload,
} from './server/ai/mausamMasterPrompt';
import {
  RAINVIEWER_MAX_NATIVE_ZOOM,
  RAINVIEWER_METADATA_URL,
  buildRainViewerTileUrl,
  validateRainViewerMetadata,
  type ValidatedRainViewerMetadata,
} from './src/services/radarService';

dotenv.config();

// Process-level crash prevention (prevents container unexpected closed connection)
process.on('uncaughtException', (err) => {
  console.error('[Mausam Server] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Mausam Server] Unhandled Rejection:', reason);
});

interface GroundingLink {
  title: string;
  url: string;
  type: 'search' | 'maps';
  snippet?: string;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '1mb' }));

  // API Routes
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Consolidated Vercel Serverless Gateways (5-function architecture)
  app.get('/api/weather/google', (req, res) => googleWeatherHandler(req, res));
  app.all('/api/weather', (req, res) => weatherHandler(req, res));
  app.all('/api/warnings', (req, res) => warningsHandler(req, res));
  app.all('/api/radar', (req, res, next) => {
    if (req.query?.station || (req.query?.lat !== undefined && !req.query?.mode)) {
      return next();
    }
    return radarHandler(req, res);
  });
  app.all('/api/system', (req, res) => systemHandler(req, res));
  app.all('/api/system/health', (req, res) => {
    req.query = { ...(req.query || {}), mode: 'health' };
    return systemHandler(req, res);
  });
  app.all('/api/system/providers', (req, res) => {
    req.query = { ...(req.query || {}), mode: 'providers' };
    return systemHandler(req, res);
  });
  app.all('/api/system/readiness', (req, res) => {
    req.query = { ...(req.query || {}), mode: 'readiness' };
    return systemHandler(req, res);
  });
  app.all('/api/system/capabilities', (req, res) => {
    req.query = { ...(req.query || {}), mode: 'capabilities' };
    return systemHandler(req, res);
  });
  app.all('/api/ai', (req, res) => aiHandler(req, res));
  app.all('/api/cyclone', (req, res) => cycloneHandler(req, res));
  app.all('/api/cyclone/*', (req, res) => cycloneHandler(req, res));
  app.all('/api/nwp/gefs', (req, res) => gefsHandler(req, res));
  app.all('/api/nwp', (req, res) => nwpHandler(req, res));
  app.all('/api/nwp/*', (req, res) => nwpHandler(req, res));

  // Severe Weather Government Warning Pipeline Route (NDMA SACHET + IMD)
  app.use('/api/warnings', warningsRouter);

  // Unified Production Weather API Router (Open-Meteo, IMD, CPCB, SACHET, INCOIS, Radar, Health, Cache, PostgreSQL)
  app.use('/api', unifiedApiRouter);

  // Official IMD Data Connector Routes
  app.use('/api/imd', imdRouter);

  // Multi-Source Weather & Ingestion Engine (IMD, CPCB, INCOIS, NDMA, AccuWeather, Google Weather, Open-Meteo)
  app.use('/api/v2', multiSourceRouter);

  // Real Location-Aware Endpoints (Solar, AQI, Doppler Radar, Station Telemetry, Hourly, Daily, Unified Bundle)
  app.use('/api', realMausamRouter);

  // Authoritative Multi-Persona & External Data Services (CPCB, Tides, Marine, Azure Alerts)
  app.use('/api/authoritative', authoritativeRouter);

  // Weather News & Situation Reports RSS Aggregation (Context Only — Separate from Official Alerts)
  app.use('/api/weather-news', weatherNewsRouter);

  // Official IMD Agromet (GKMS) Live Metadata Endpoint
  app.use('/api/agromet', agrometImdRouter);

  // Global Geocoding & Reverse Geocoding Gateway (Photon/OSM + BigDataCloud/Open-Meteo fallback)
  app.get('/api/geocode/google', (req, res) => googleGeocodeHandler(req, res));
  app.use('/api/geocode', geocodeRouter);
  app.use('/api/pincode', pincodeRouter);
  app.use('/api/push', pushRouter);

  // Broadcast TTS Endpoint (gracefully instructs client to use Web Speech API when server TTS is not configured)
  app.post('/api/tts', async (req: express.Request, res: express.Response) => {
    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!rawText) {
      return res.status(400).json({ ok: false, error: 'Missing bulletin text for speech synthesis.' });
    }
    if (rawText.length > 3500) {
      return res.status(400).json({ ok: false, error: 'Bulletin text exceeds maximum narration length.' });
    }
    return res.status(503).json({
      ok: false,
      code: 'TTS_PROVIDER_NOT_CONFIGURED',
      fallback: 'browser-speech',
      error: 'Server-side neural TTS is not configured; using browser Web Speech synthesis.',
    });
  });

  // AI Assistant endpoint: Ask Mausam with Search & Maps Grounding
  const handleAskMausam = async (req: express.Request, res: express.Response) => {
    try {
      const {
        prompt,
        station,
        weatherContext,
        mode = 'auto', // 'auto' | 'search' | 'maps' | 'standard'
        lat,
        lng,
        location,
        observation,
        airQuality,
        pollen,
        astronomy,
        metadata,
        forecast,
        warning,
        preferredLanguage,
      } = req.body;
      const remoteAssistantEnabled = MausamAssistantService.isRemoteEnabled();

      const rawLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : (location?.latitude ?? station?.lat ?? null);
      const rawLon = typeof lng === 'number' && Number.isFinite(lng) ? lng : (location?.longitude ?? station?.lng ?? null);
      const latitude = typeof rawLat === 'number' && Number.isFinite(rawLat) ? rawLat : 20.2961;
      const longitude = typeof rawLon === 'number' && Number.isFinite(rawLon) ? rawLon : 85.8245;

      // Build structured context payload strictly adhering to Master System Prompt (nulls preserved when unavailable)
      const telemetryContext: MausamAIContextPayload = {
        location: {
          country: location?.country || 'India',
          state: location?.state || station?.state || 'Unavailable',
          city: location?.city || station?.district || station?.name || 'Selected Location',
          station: location?.station || station?.name || 'Synoptic Grid Point',
          stationId: location?.stationId || station?.code || 'N/A',
          latitude,
          longitude,
        },
        observation: {
          temperatureC: observation?.temperatureC ?? weatherContext?.temp ?? null,
          feelsLikeC: observation?.feelsLikeC ?? weatherContext?.feelsLike ?? null,
          condition: observation?.condition || weatherContext?.condition || 'Condition Unavailable',
          relativeHumidity: observation?.relativeHumidity ?? weatherContext?.humidity ?? null,
          windSpeedKmh: observation?.windSpeedKmh ?? weatherContext?.windSpeed ?? null,
          windDirection: observation?.windDirection || weatherContext?.windDirection || '—',
          windDirectionDegrees: observation?.windDirectionDegrees ?? weatherContext?.windDirectionDeg ?? null,
          pressureHpa: observation?.pressureHpa ?? weatherContext?.pressure ?? null,
          visibilityKm: observation?.visibilityKm ?? weatherContext?.visibilityKm ?? null,
          dewPointC: observation?.dewPointC ?? weatherContext?.dewPoint ?? null,
          rainfall24hMm: observation?.rainfall24hMm ?? weatherContext?.precipitation ?? null,
          rainProbability: observation?.rainProbability ?? weatherContext?.precipitationProbability ?? null,
          uvIndex: observation?.uvIndex ?? weatherContext?.uv ?? null,
        },
        airQuality: {
          aqi: airQuality?.aqi ?? weatherContext?.aqi ?? null,
          pm25: airQuality?.pm25 ?? weatherContext?.aqiPm25 ?? null,
          pm10: airQuality?.pm10 ?? weatherContext?.aqiPm10 ?? null,
          category: airQuality?.category ?? weatherContext?.aqiStatus ?? 'Unavailable',
        },
        pollen: {
          index: pollen?.index ?? weatherContext?.pollenCount ?? null,
          category: pollen?.category ?? weatherContext?.pollen ?? 'Unavailable',
        },
        astronomy: {
          sunrise: astronomy?.sunrise ?? weatherContext?.sunrise ?? null,
          sunset: astronomy?.sunset ?? weatherContext?.sunset ?? null,
        },
        metadata: {
          observedAt: metadata?.observedAt || new Date().toISOString(),
          updatedAt: metadata?.updatedAt || new Date().toISOString(),
          source: metadata?.source || 'Open-Meteo',
          status: metadata?.status || 'Recent',
        },
        forecast: forecast || [],
        warning: warning || {
          active: false,
        },
        preferredLanguage: preferredLanguage || 'English',
      };

      const resolvedSource = telemetryContext.metadata?.source || 'Open-Meteo';
      const imdStatusStr = MAUSAM_RUNTIME_CONFIG.officialImdEnabled ? 'Operational' : 'Optional (Disabled)';

      const cleanPrompt = (prompt || '').trim().toLowerCase();
      const isDeveloperQuery =
        cleanPrompt.includes('who developed') ||
        cleanPrompt.includes('who created') ||
        cleanPrompt.includes('who built') ||
        cleanPrompt.includes('who made') ||
        cleanPrompt.includes('developer');

      const isMausamOverview =
        cleanPrompt.includes('what is mausam') ||
        cleanPrompt.includes('what does mausam do') ||
        cleanPrompt === 'about mausam' ||
        cleanPrompt.includes('what can you do');

      if (isDeveloperQuery) {
        return res.json({
          response: "I don't have verified developer information in my current project data. MAUSAM is an atmospheric intelligence platform consolidating official telemetry from IMD, NDMA, CPCB, and INCOIS.",
          source: 'MAUSAM Knowledge Base',
          groundingSources: [],
          modeUsed: 'offline',
        });
      }

      if (isMausamOverview) {
        return res.json({
          response: "MAUSAM is a meteorological and atmospheric information platform designed to provide weather observations, forecasts, warnings, air-quality information, radar/map data, and agrometeorological information for locations across India.",
          source: 'MAUSAM Knowledge Base',
          groundingSources: [],
          modeUsed: 'offline',
        });
      }

      if (!remoteAssistantEnabled) {
        // Grounded local meteorological intelligence strictly adhering to truthful source attribution
        const loc = telemetryContext.location;
        const obs = telemetryContext.observation;
        const aq = telemetryContext.airQuality;
        const pol = telemetryContext.pollen;
        const fmtVal = (v: number | null | undefined, unit: string) =>
          typeof v === 'number' && Number.isFinite(v) ? `${v}${unit}` : 'Unavailable';
        const windDegStr =
          typeof obs?.windDirectionDegrees === 'number' && Number.isFinite(obs.windDirectionDegrees)
            ? ` (${obs.windDirectionDegrees}°)`
            : '';
        return res.json({
          response: `${loc?.city}, ${loc?.state}

• Weather Source: ${resolvedSource}
• IMD Direct Access: ${imdStatusStr}
• Current Observation: ${fmtVal(obs?.temperatureC, '°C')} — ${obs?.condition || 'Condition Unavailable'}
• Feels like: ${fmtVal(obs?.feelsLikeC, '°C')}
• Relative Humidity: ${fmtVal(obs?.relativeHumidity, '%')}
• Wind: ${fmtVal(obs?.windSpeedKmh, ' km/h')} ${obs?.windDirection || '—'}${windDegStr}
• Pressure: ${fmtVal(obs?.pressureHpa, ' hPa')}
• AQI: ${fmtVal(aq?.aqi, '')} (${aq?.category || 'Unavailable'})
• Pollen: ${pol?.category || 'Unavailable'}

Updated: ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST
Source: ${resolvedSource}`,
          source: resolvedSource,
          groundingSources: [],
          modeUsed: 'grounded-local',
        });
      }

      const systemInstruction = buildMausamSystemInstruction(telemetryContext);
      const completion = await MausamAssistantService.completeChat({
        systemInstruction,
        prompt: prompt || 'Provide a current meteorological briefing.',
        temperature: 0.25,
      });

      if (completion.ok && completion.text) {
        return res.json({
          response: completion.text,
          source: resolvedSource,
          groundingSources: [] as GroundingLink[],
          modeUsed: `assistant (${completion.model})`,
        });
      }

      // Deterministic grounded fallback when upstream assistant call fails
      const fallbackResponse = generateMausamGroundedFallback(prompt, telemetryContext);
      return res.json({
        response: fallbackResponse.text,
        source: resolvedSource,
        groundingSources: fallbackResponse.sources,
        modeUsed: 'telemetry-grounded-fallback',
      });
    } catch (error: any) {
      console.error('Error in /api/ask-mausam:', error);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const errSource = body.metadata?.source || 'Open-Meteo';
      const fallbackText = `MAUSAM Atmospheric Intelligence

Location: ${body.station?.district || body.station?.name || 'India'} (${body.station?.state || 'National'})
Observation: ${body.weatherContext?.temp ?? '—'}°C — ${body.weatherContext?.condition ?? 'Condition Unavailable'}
Humidity: ${body.weatherContext?.humidity ?? '—'}% | Wind: ${body.weatherContext?.windSpeed ?? '—'} km/h
Air Quality Index: ${body.weatherContext?.aqi ?? '—'} (${body.weatherContext?.aqiStatus ?? 'Unavailable'})

Advisory: Monitor live operational feeds when telemetry recovers.

Updated: ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST
Source: ${errSource}`;

      res.json({
        response: fallbackText,
        source: errSource,
        groundingSources: [],
        modeUsed: 'offline',
      });
    }
  };

  app.post('/api/ask-mausam', handleAskMausam);
  app.post('/api/mausam/chat', handleAskMausam);

  // Grounded Meteorological Bulletin endpoint (provider-neutral with deterministic fallback)
  app.post('/api/ai/search-grounded-bulletin', async (req, res) => {
    const { query, state, district } = (req.body && typeof req.body === 'object' ? req.body : {}) as any;
    const regionLabel = `${district ? `${district}, ` : ''}${state || 'India'}`;
    const fallbackBulletin = `Meteorological Guidance for ${regionLabel}:
Live assistant narrative is not configured; consult the active IMD / SACHET Warnings, Doppler Radar, and NWP Forecast panels for verified observations and official bulletins.`;

    if (!MausamAssistantService.isRemoteEnabled()) {
      return res.json({
        bulletin: fallbackBulletin,
        sources: [{ title: 'India Meteorological Department (IMD)', url: 'https://mausam.imd.gov.in' }],
      });
    }

    const prompt =
      query ||
      `Provide a concise meteorological guidance checklist and official IMD/NDMA bulletin pointers for ${regionLabel} without fabricating live measurements.`;
    const completion = await MausamAssistantService.completeChat({
      systemInstruction:
        'You are an IMD Meteorological Bulletin assistant. Never fabricate live measurements or alert counts; clearly reference official IMD/NDMA verification channels.',
      prompt,
      temperature: 0.2,
    });

    return res.json({
      bulletin: completion.ok && completion.text ? completion.text : fallbackBulletin,
      sources: [{ title: 'India Meteorological Department (IMD)', url: 'https://mausam.imd.gov.in' }],
    });
  });

  // Nearby meteorological facilities endpoint (provider-neutral with verified official links)
  app.post('/api/ai/maps-grounded-places', async (req, res) => {
    const { query, locationName } = (req.body && typeof req.body === 'object' ? req.body : {}) as any;
    const fallbackPlaces = [
      { title: `IMD Meteorological Centre (${locationName || 'Regional'})`, url: 'https://mausam.imd.gov.in' },
      { title: `NDMA Emergency Operations Portal (${locationName || 'Local'})`, url: 'https://ndma.gov.in' },
      { title: 'National Doppler Weather Radar Network', url: 'https://mausam.imd.gov.in/radar' },
    ];

    if (!MausamAssistantService.isRemoteEnabled()) {
      return res.json({
        analysis: `Key meteorological infrastructure references for ${locationName || 'this sector'}: IMD Regional Meteorological Centres, Automatic Weather Stations (AWS), and NDMA District Emergency Operations Centres.`,
        places: fallbackPlaces,
      });
    }

    const prompt =
      query ||
      `Summarize the types of IMD Doppler Weather Radar stations, observatories, and NDMA emergency resources relevant near ${locationName || 'this region'} without fabricating coordinates or distances.`;
    const completion = await MausamAssistantService.completeChat({
      systemInstruction:
        'You are a geographic meteorology assistant for India. Describe relevant IMD and NDMA facility networks concisely without inventing unverified coordinates or distances.',
      prompt,
      temperature: 0.2,
    });

    return res.json({
      analysis:
        completion.ok && completion.text
          ? completion.text
          : `Operational facilities for ${locationName || 'this region'}: IMD Regional Meteorological Centre, Automatic Weather Stations (AWS), and NDMA emergency centers.`,
      places: fallbackPlaces,
    });
  });

  // Open-Meteo and Air Quality server-side proxy routes to bypass browser cross-origin blocks
  // In-memory cache with stale-on-error fallback for rate-limit resilience on shared networks (e.g. college Wi-Fi)
  const proxyCache = new Map<string, { data: any; expiresAt: number; savedAt: number }>();
  const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes fresh
  const STALE_TTL_MS = 60 * 60 * 1000; // 60 minutes stale tolerance
  const PROXY_CACHE_MAX = 200;

  const setProxyCache = (key: string, data: any, now: number) => {
    if (proxyCache.size >= PROXY_CACHE_MAX) {
      const oldestKey = proxyCache.keys().next().value;
      if (oldestKey !== undefined) proxyCache.delete(oldestKey);
    }
    proxyCache.set(key, { data, expiresAt: now + CACHE_TTL_MS, savedAt: now });
  };

  app.get('/api/proxy/open-meteo', async (req, res) => {
    const lat = Number(req.query.latitude);
    const lon = Number(req.query.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: 'Valid latitude [-90,90] and longitude [-180,180] are required.' });
    }

    const queryString = new URLSearchParams(req.query as any).toString();
    const cacheKey = `meteo:${queryString}`;
    const now = Date.now();
    const cached = proxyCache.get(cacheKey);

    if (cached && now < cached.expiresAt) {
      res.setHeader('X-Mausam-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json(cached.data);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const targetUrl = `https://api.open-meteo.com/v1/forecast?${queryString}`;
      const response = await fetch(targetUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mausam-Intelligence-Proxy/1.0' },
      });

      if (response.ok) {
        const data = await response.json();
        setProxyCache(cacheKey, data, now);
        res.setHeader('X-Mausam-Cache', 'MISS');
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.json(data);
      }

      if (cached && now - cached.savedAt < STALE_TTL_MS) {
        console.warn(`[Open-Meteo Proxy] Upstream HTTP ${response.status}. Serving stale cache.`);
        res.setHeader('X-Mausam-Cache', 'STALE');
        return res.json(cached.data);
      }

      return res.status(response.status).json({ error: `Upstream error HTTP ${response.status}` });
    } catch (err: any) {
      console.error('[Open-Meteo Proxy Error]', err?.message);
      if (cached) {
        res.setHeader('X-Mausam-Cache', 'STALE_FALLBACK');
        return res.json(cached.data);
      }
      return res.status(502).json({ error: err?.message || 'Proxy upstream fetch failed' });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/proxy/air-quality', async (req, res) => {
    const lat = Number(req.query.latitude);
    const lon = Number(req.query.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: 'Valid latitude [-90,90] and longitude [-180,180] are required.' });
    }

    const queryString = new URLSearchParams(req.query as any).toString();
    const cacheKey = `aqi:${queryString}`;
    const now = Date.now();
    const cached = proxyCache.get(cacheKey);

    if (cached && now < cached.expiresAt) {
      res.setHeader('X-Mausam-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.json(cached.data);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const targetUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${queryString}`;
      const response = await fetch(targetUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mausam-Intelligence-Proxy/1.0' },
      });

      if (response.ok) {
        const data = await response.json();
        setProxyCache(cacheKey, data, now);
        res.setHeader('X-Mausam-Cache', 'MISS');
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.json(data);
      }

      if (cached && now - cached.savedAt < STALE_TTL_MS) {
        res.setHeader('X-Mausam-Cache', 'STALE');
        return res.json(cached.data);
      }

      return res.status(response.status).json({ error: `Upstream error HTTP ${response.status}` });
    } catch (err: any) {
      console.error('[Air-Quality Proxy Error]', err?.message);
      if (cached) {
        res.setHeader('X-Mausam-Cache', 'STALE_FALLBACK');
        return res.json(cached.data);
      }
      return res.status(502).json({ error: err?.message || 'Proxy upstream fetch failed' });
    } finally {
      clearTimeout(timeout);
    }
  });

  // RainViewer & Doppler Radar Proxy with validation, host allowlist, and in-flight dedupe
  let cachedRadarMaps: { data: ValidatedRainViewerMetadata; expiresAt: number; savedAt: number } | null = null;
  let inFlightRadarMaps: Promise<{ data: ValidatedRainViewerMetadata; stale: boolean } | null> | null = null;
  const RADAR_CACHE_TTL = 3 * 60 * 1000; // 3 minutes

  const fetchRainViewerMaps = async (): Promise<{ data: ValidatedRainViewerMetadata; stale: boolean } | null> => {
    const now = Date.now();
    if (cachedRadarMaps && now < cachedRadarMaps.expiresAt) {
      return { data: cachedRadarMaps.data, stale: cachedRadarMaps.data.stale };
    }
    if (inFlightRadarMaps) {
      return inFlightRadarMaps;
    }

    const task = (async (): Promise<{ data: ValidatedRainViewerMetadata; stale: boolean } | null> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch(RAINVIEWER_METADATA_URL, {
          signal: controller.signal,
          headers: { 'User-Agent': 'Mausam-Intelligence-Proxy/1.0' },
        });
        if (response.ok) {
          const raw = await response.json();
          const validated = validateRainViewerMetadata(raw, now);
          if (validated) {
            cachedRadarMaps = { data: validated, expiresAt: now + RADAR_CACHE_TTL, savedAt: now };
            return { data: validated, stale: validated.stale };
          }
          console.warn('[Radar Proxy] Upstream RainViewer metadata failed schema/host validation');
        }
      } catch (e: unknown) {
        console.warn('[Radar Proxy] Upstream RainViewer fetch notice:', e instanceof Error ? e.message : e);
      } finally {
        clearTimeout(timeout);
      }
      if (cachedRadarMaps) {
        return { data: cachedRadarMaps.data, stale: true };
      }
      return null;
    })();

    inFlightRadarMaps = task.finally(() => {
      if (inFlightRadarMaps === task) {
        inFlightRadarMaps = null;
      }
    });
    return inFlightRadarMaps;
  };

  const radarProxyHandler = async (req: express.Request, res: express.Response) => {
    const station = req.query.station as string | undefined;
    const product = (req.query.product as string | undefined) || 'MAXZ';

    // If specific station radar product is requested (e.g. PPZ, MAXZ)
    if (station) {
      const result = await fetchRainViewerMaps();
      const mapsData = result?.data;
      const latestFrame = mapsData && mapsData.past.length > 0 ? mapsData.past[mapsData.past.length - 1] : null;
      const tileUrl = latestFrame && mapsData ? buildRainViewerTileUrl(mapsData.host, latestFrame.path) : null;

      if (!latestFrame || !tileUrl) {
        return res.json({
          product,
          label: product,
          fullName: `${product} Doppler Scan (${station})`,
          description: 'Atmospheric Doppler radar observation data',
          unit: 'dBZ',
          source: 'RainViewer',
          sourceAttribution: 'Weather radar composite data by RainViewer',
          status: 'UNAVAILABLE',
          available: false,
          observed: 'Unavailable',
          tileUrl: undefined,
          isFallback: false,
          maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
        });
      }

      const observedTime =
        new Date(latestFrame.time * 1000).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }) + ' IST';

      return res.json({
        product,
        label: product,
        fullName: `${product} Doppler Scan (${station})`,
        description: 'Atmospheric Doppler radar observation data',
        unit: 'dBZ',
        source: 'RainViewer',
        sourceAttribution: 'Weather radar composite data by RainViewer',
        status: result?.stale ? 'STALE' : 'LIVE',
        available: true,
        observed: observedTime,
        tileUrl,
        isFallback: false,
        maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
        rawTimestamp: latestFrame.time * 1000,
      });
    }

    // General RainViewer radar maps requested
    const result = await fetchRainViewerMaps();
    if (result) {
      res.setHeader('Cache-Control', 'public, max-age=180');
      return res.json({
        version: result.data.version,
        generated: result.data.generated,
        host: result.data.host,
        radar: {
          past: result.data.past,
          nowcast: result.data.nowcast,
        },
        satellite: { infrared: [] },
        maxNativeZoom: result.data.maxNativeZoom,
        stale: result.stale,
      });
    }

    // Upstream unavailable - return truthful UNAVAILABLE status without fabricating frames
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      status: 'UNAVAILABLE',
      available: false,
      message: 'Radar data currently unavailable from upstream provider',
      version: '2.0',
      host: '',
      radar: {
        past: [],
        nowcast: [],
      },
      satellite: { infrared: [] },
      maxNativeZoom: RAINVIEWER_MAX_NATIVE_ZOOM,
    });
  };

  app.get('/api/proxy/rainviewer', radarProxyHandler);

  app.get('/api/satellite/latest', async (req, res) => {
    try {
      const channel = ((req.query?.channel || req.query?.type || 'ir1') as string).toLowerCase();
      const urls: Record<string, string> = {
        ir1: 'https://mausam.imd.gov.in/Satellite/Converted/IR1.gif',
        vis: 'https://mausam.imd.gov.in/Satellite/Converted/VIS.gif',
        wv: 'https://mausam.imd.gov.in/Satellite/Converted/WV.gif',
        rgb: 'https://mausam.imd.gov.in/Satellite/Converted/RGB.gif',
      };
      const targetUrl = urls[channel] || urls.ir1;
      const headRes = await fetch(targetUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(4000),
      }).catch(() => null);

      const isImage = headRes?.ok && (headRes.headers.get('content-type') || '').startsWith('image/');
      if (isImage) {
        return res.json({
          ok: true,
          channel,
          satellite: 'INSAT-3D / INSAT-3DR',
          source: 'India Meteorological Department (IMD)',
          imageUrl: targetUrl,
          status: 'LIVE',
          observedAt: new Date().toISOString(),
          fetchedAt: new Date().toISOString(),
        });
      }

      return res.json({
        ok: false,
        channel,
        satellite: 'INSAT-3D / INSAT-3DR',
        source: 'India Meteorological Department (IMD)',
        status: 'UNAVAILABLE',
        imageUrl: null,
        message: 'Official INSAT satellite feed is temporarily offline or inaccessible.',
        errorCode: 'SATELLITE_FEED_UNAVAILABLE',
      });
    } catch (err: any) {
      return res.json({
        ok: false,
        satellite: 'INSAT-3D / INSAT-3DR',
        status: 'UNAVAILABLE',
        imageUrl: null,
        message: 'Satellite telemetry unreachable.',
      });
    }
  });

  // Global Express Error Middleware (catches unexpected router rejections before crashing)
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('[Mausam Express Error]', err);
    if (res.headersSent) {
      return next(err);
    }
    res.status(500).json({ error: err?.message || 'Internal Server Error' });
  });

  // Serve public static assets (including emergency alert sound files)
  app.use('/sounds', express.static(path.join(process.cwd(), 'public/sounds'), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wav')) {
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Accept-Ranges', 'bytes');
      } else if (filePath.endsWith('.mp3')) {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Accept-Ranges', 'bytes');
      }
    },
  }));
  app.use(express.static(path.join(process.cwd(), 'public')));

  // Serve pre-built bundle when in production OR when running inside a Cloud Run preview
  // container (HMR disabled) with a compiled dist/index.html. This cuts initial page load
  // from hundreds of unbundled Vite module requests down to ~5 cached chunks, preventing
  // preview-gateway "Rate exceeded." responses while preserving Vite dev mode locally.
  const distPath = path.join(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isHmrDisabled =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE || process.env.K_REVISION);
  const hasBuiltDist = fs.existsSync(distIndexPath);
  const useBundledDist = process.env.NODE_ENV === 'production' || (isHmrDisabled && hasBuiltDist);

  if (!useBundledDist) {
    // Serve raw untouched MapLibre worker script (avoid Vite injecting /@vite/client into Web Workers)
    app.get('/node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', (req, res, next) => {
      if (Object.prototype.hasOwnProperty.call(req.query, 'url')) {
        return next();
      }
      const workerFile = path.join(
        process.cwd(),
        'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'
      );
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(workerFile);
    });

    // Prevent stale browser SW registrations (/registerSW.js, /sw.js, /dev-sw.js) from receiving
    // Vite's SPA index.html fallback (which triggers "Uncaught SyntaxError: Unexpected token '<'").
    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('// Dev mode: Service Worker registration disabled\n');
    });

    app.get(['/sw.js', '/dev-sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        'self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",(e)=>e.waitUntil(self.registration.unregister()));\n'
      );
    });

    // Never return HTML for missing production chunks, workbox bundles, or static scripts in dev mode
    app.get(/^\/(assets\/|workbox-|js\/).*\.(js|mjs|css|map)$/i, (_req, res) => {
      res.status(404).type('text/plain').send('Not Found');
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !isHmrDisabled,
        ...(isHmrDisabled ? { ws: false as const } : {}),
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Keep preview SW disabled so stale cached HTML never blocks updated builds
    if (process.env.NODE_ENV !== 'production') {
      app.get('/registerSW.js', (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send('// Preview mode: Service Worker disabled\n');
      });
      app.get(['/sw.js', '/dev-sw.js'], (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(
          'self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",(e)=>e.waitUntil(self.registration.unregister()));\n'
        );
      });
    }

    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          }
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (/\.(js|mjs|css|map|json|png|jpe?g|webp|svg|ico|woff2?|pbf|webmanifest)$/i.test(req.path)) {
        return res.status(404).type('text/plain').send('Not Found');
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(distIndexPath);
    });
  }

  // Non-blocking startup capability check (never throws or blocks boot when optional VAPID keys are absent)
  getPushAvailability();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mausam Server running on http://localhost:${PORT}`);
    console.log(`  ➜  Local:   http://localhost:${PORT}/`);
    console.log(`  ➜  Network: http://0.0.0.0:${PORT}/`);
  });

  // Cloud Run / Reverse Proxy Keep-Alive alignment (prevents premature connection drops)
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  const shutdown = () => {
    server.close(async () => {
      try {
        const [{ weatherDatabase }, { dbService }] = await Promise.all([
          import('./server/database/db'),
          import('./backend/database/db'),
        ]);
        await Promise.allSettled([weatherDatabase.close(), dbService.close()]);
      } catch {
        // ignore shutdown close errors
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
