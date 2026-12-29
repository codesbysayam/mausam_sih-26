// ====================================================================
// MAUSAM Atmospheric Intelligence Platform
// ECMWF Provider - European Centre for Medium-Range Weather Forecasts Adapter
//
// Rules enforced:
// 1. Fetches ECMWF IFS 0.25° open-data subset (`ecmwf_ifs025`) via Open-Meteo.
// 2. Does NOT claim native 9 km IFS HRES resolution (not ingested directly).
// 3. NEVER labels ECMWF data as 'direct IMD data'.
// 4. Extracts physical suite: temp, dew point, RH, precip, MSLP, wind, cloud layers, CAPE, visibility.
// ====================================================================

import type { NWPModelRun, NWPForecastPoint } from '../../types/nwp.js';
import type { NWPProvider } from './wrfProvider.js';
import { sanitizePoint } from './nwpNormalizer.js';

export class ECMWFProvider implements NWPProvider {
  public readonly name = 'ECMWF IFS 0.25° Provider (via Open-Meteo)';

  private readonly endpoint = 'https://api.open-meteo.com/v1/forecast';

  public async getLatestRun(latitude: number, longitude: number, signal?: AbortSignal): Promise<NWPModelRun> {
    const nowIso = new Date().toISOString();

    try {
      const params = new URLSearchParams({
        latitude: latitude.toString(),
        longitude: longitude.toString(),
        models: 'ecmwf_ifs025',
        hourly: [
          'temperature_2m',
          'apparent_temperature',
          'relative_humidity_2m',
          'dew_point_2m',
          'precipitation',
          'precipitation_probability',
          'rain',
          'showers',
          'snowfall',
          'weather_code',
          'pressure_msl',
          'surface_pressure',
          'cloud_cover',
          'cloud_cover_low',
          'cloud_cover_mid',
          'cloud_cover_high',
          'visibility',
          'wind_speed_10m',
          'wind_direction_10m',
          'wind_gusts_10m',
          'cape',
        ].join(','),
        timezone: 'UTC',
      });

      const url = `${this.endpoint}?${params.toString()}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const onAbort = () => controller.abort();
      if (signal) signal.addEventListener('abort', onAbort);

      let res: Response;
      try {
        res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mausam-Atmospheric-Platform/3.0 (ECMWF Adapter)',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
        if (signal) signal.removeEventListener('abort', onAbort);
      }

      if (!res.ok) {
        throw new Error(`ECMWF API returned HTTP ${res.status}`);
      }

      const json = await res.json();
      if (!json || !json.hourly || !Array.isArray(json.hourly.time) || json.hourly.time.length === 0) {
        throw new Error('ECMWF payload missing valid hourly forecast points');
      }

      const times: string[] = json.hourly.time;
      const h = json.hourly;

      const points: NWPForecastPoint[] = [];
      for (let i = 0; i < times.length; i++) {
        points.push(
          sanitizePoint(
            {
              validTime: times[i],
              temperature2m: h.temperature_2m?.[i],
              apparentTemperature: h.apparent_temperature?.[i],
              dewPoint2m: h.dew_point_2m?.[i],
              relativeHumidity: h.relative_humidity_2m?.[i],
              precipitation: h.precipitation?.[i],
              rain: h.rain?.[i],
              showers: h.showers?.[i],
              snowfall: h.snowfall?.[i],
              precipitationProbability: h.precipitation_probability?.[i],
              windSpeed10m: h.wind_speed_10m?.[i],
              windDirection10m: h.wind_direction_10m?.[i],
              windGusts10m: h.wind_gusts_10m?.[i],
              pressureMSL: h.pressure_msl?.[i] ?? h.surface_pressure?.[i],
              cloudCover: h.cloud_cover?.[i],
              cloudCoverLow: h.cloud_cover_low?.[i],
              cloudCoverMid: h.cloud_cover_mid?.[i],
              cloudCoverHigh: h.cloud_cover_high?.[i],
              visibility: h.visibility?.[i],
              cape: h.cape?.[i],
              weatherCode: h.weather_code?.[i],
            },
            i
          )
        );
      }

      // Open-Meteo does not expose the upstream IFS initialization cycle timestamp;
      // leave runTime empty instead of presenting validFrom as the run init time.
      return {
        model: 'ECMWF',
        provider: 'European Centre for Medium-Range Weather Forecasts (via Open-Meteo)',
        runTime: '',
        validFrom: times[0] || '',
        validUntil: times[times.length - 1] || '',
        resolution: '0.25° (~25 km Open Data Subset via Open-Meteo ecmwf_ifs025)',
        forecastHours: times.length,
        status: 'LIVE',
        source: 'Open-Meteo → ECMWF IFS 0.25° (ecmwf_ifs025)',
        fetchedAt: nowIso,
        points,
      };
    } catch (err: any) {
      if (err.name === 'AbortError') throw err;
      return {
        model: 'ECMWF',
        provider: 'European Centre for Medium-Range Weather Forecasts (via Open-Meteo)',
        runTime: '',
        validFrom: '',
        validUntil: '',
        resolution: '0.25° (~25 km Open Data Subset)',
        status: 'UNAVAILABLE',
        source: 'Open-Meteo → ECMWF IFS 0.25° (ecmwf_ifs025)',
        fetchedAt: nowIso,
        points: [],
        unavailableReason: `ECMWF IFS (Open-Meteo) source unavailable: ${err.message || 'Network failure'}`,
      };
    }
  }
}

export const ecmwfProvider = new ECMWFProvider();
