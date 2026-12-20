// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Cross-Source Validation Engine
// ====================================================================

import { NormalizedWeather, NormalizedForecast, NormalizedAQI } from '../normalization/types';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export class WeatherValidator {
  /** Validate geographical coordinates. */
  public static validateCoordinates(lat: number, lon: number): boolean {
    return (
      isFiniteNumber(lat) &&
      isFiniteNumber(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    );
  }

  /** Validate a parseable observation timestamp that is not far in the future. */
  public static validateTimestamp(timestampStr: string): boolean {
    if (typeof timestampStr !== 'string' || !timestampStr.trim()) return false;
    const timestamp = new Date(timestampStr).getTime();
    if (!Number.isFinite(timestamp)) return false;
    const maxFuture = Date.now() + 24 * 60 * 60 * 1000;
    return timestamp <= maxFuture;
  }

  /**
   * Strict verification of a current weather observation.
   * Null values mean unavailable (valid); supplied values must be finite and plausible.
   */
  public static validateObservation(obs: Partial<NormalizedWeather>): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!obs.location || !this.validateCoordinates(obs.location.latitude, obs.location.longitude)) {
      errors.push(`Invalid location coordinates: ${obs.location?.latitude}, ${obs.location?.longitude}`);
    }

    if (!obs.observedAt || !this.validateTimestamp(obs.observedAt)) {
      errors.push(`Invalid observation timestamp: ${obs.observedAt}`);
    }

    const checkRange = (
      field: string,
      value: unknown,
      min: number,
      max: number,
      unit: string
    ) => {
      if (value === null || value === undefined) return;
      if (!isFiniteNumber(value)) {
        errors.push(`${field} must be a finite number, got: ${value}`);
      } else if (value < min || value > max) {
        errors.push(`${field} out of physical limits (${min}-${max}${unit}): ${value}`);
      }
    };

    checkRange('Temperature', obs.temperature, -80, 65, '°C');
    checkRange('Feels-like temperature', obs.feelsLike, -100, 80, '°C');
    checkRange('Humidity', obs.humidity, 0, 100, '%');
    checkRange('Dew point', obs.dewPoint, -100, 65, '°C');
    checkRange('Pressure', obs.pressure, 800, 1100, ' hPa');
    checkRange('Wind speed', obs.windSpeed, 0, 450, ' km/h');
    checkRange('Wind gust', obs.windGust, 0, 500, ' km/h');
    checkRange('Visibility', obs.visibility, 0, 500, ' km');
    checkRange('Cloud cover', obs.cloudCover, 0, 100, '%');
    checkRange('Precipitation', obs.precipitation, 0, Number.MAX_VALUE, ' mm');
    checkRange('Rainfall 1h', obs.rainfall1h, 0, Number.MAX_VALUE, ' mm');
    checkRange('Rainfall 3h', obs.rainfall3h, 0, Number.MAX_VALUE, ' mm');
    checkRange('Rainfall 24h', obs.rainfall24h, 0, Number.MAX_VALUE, ' mm');

    if (obs.uvIndex !== null && obs.uvIndex !== undefined) {
      if (!isFiniteNumber(obs.uvIndex)) {
        errors.push(`UV index must be a finite number, got: ${obs.uvIndex}`);
      } else if (obs.uvIndex < 0 || obs.uvIndex > 25) {
        warnings.push(`UV index ${obs.uvIndex} is unusual (expected range 0-25)`);
      }
    }

    if (
      obs.windDirectionDegrees !== null &&
      obs.windDirectionDegrees !== undefined &&
      (!isFiniteNumber(obs.windDirectionDegrees) ||
        obs.windDirectionDegrees < 0 ||
        obs.windDirectionDegrees >= 360)
    ) {
      errors.push(`Wind direction degrees must be finite and within [0, 360): ${obs.windDirectionDegrees}`);
    }

    return { isValid: errors.length === 0, errors, warnings };
  }

  /** Validate forecast structure, finite metrics, physical ranges, and timestamps. */
  public static validateForecast(forecast: Partial<NormalizedForecast>): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!Array.isArray(forecast.hourly) || forecast.hourly.length === 0) {
      errors.push('Forecast must contain at least one hourly step');
    } else {
      let previousTime = 0;
      forecast.hourly.forEach((step, index) => {
        const stepTime = typeof step.time === 'string' ? new Date(step.time).getTime() : Number.NaN;
        if (!Number.isFinite(stepTime)) {
          errors.push(`Hourly step ${index} has invalid timestamp: ${step.time}`);
        } else {
          if (index > 0 && stepTime <= previousTime) {
            warnings.push(`Hourly timestamps are not strictly ascending at index ${index}`);
          }
          previousTime = stepTime;
        }

        const numericFields: Array<[string, unknown, number, number]> = [
          ['temperature', step.temperature, -80, 65],
          ['feelsLike', step.feelsLike, -100, 80],
          ['humidity', step.humidity, 0, 100],
          ['precipitationProbability', step.precipitationProbability, 0, 100],
          ['precipitation', step.precipitation, 0, Number.MAX_VALUE],
          ['windSpeed', step.windSpeed, 0, 500],
        ];
        if (step.uvIndex !== undefined) {
          numericFields.push(['uvIndex', step.uvIndex, 0, 25]);
        }
        for (const [field, value, min, max] of numericFields) {
          if (!isFiniteNumber(value) || value < min || value > max) {
            errors.push(`Hourly step ${index} has invalid ${field}: ${value}`);
          }
        }
      });
    }

    if (Array.isArray(forecast.daily)) {
      forecast.daily.forEach((day, index) => {
        const fields: Array<[string, unknown, number, number]> = [
          ['tempMax', day.tempMax, -80, 65],
          ['tempMin', day.tempMin, -80, 65],
          ['precipitationSum', day.precipitationSum, 0, Number.MAX_VALUE],
          ['precipitationProbabilityMax', day.precipitationProbabilityMax, 0, 100],
          ['windSpeedMax', day.windSpeedMax, 0, 500],
          ['uvIndexMax', day.uvIndexMax, 0, 25],
        ];
        for (const [field, value, min, max] of fields) {
          if (!isFiniteNumber(value) || value < min || value > max) {
            errors.push(`Daily forecast ${index} has invalid ${field}: ${value}`);
          }
        }
        if (day.tempMin > day.tempMax) {
          errors.push(`Daily forecast ${index} has minimum temperature above maximum temperature`);
        }
      });
    }

    return { isValid: errors.length === 0, errors, warnings };
  }

  /** Validate AQI and every supplied pollutant measurement. */
  public static validateAQI(aqi: Partial<NormalizedAQI>): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (aqi.aqi !== null && aqi.aqi !== undefined) {
      if (!isFiniteNumber(aqi.aqi)) {
        errors.push(`AQI must be a finite number, got: ${aqi.aqi}`);
      } else if (aqi.aqi < 0 || aqi.aqi > 1000) {
        errors.push(`AQI out of plausible limits (0-1000): ${aqi.aqi}`);
      }
    }

    if (aqi.pollutants) {
      for (const [code, pollutant] of Object.entries(aqi.pollutants)) {
        if (!isFiniteNumber(pollutant.concentration) || pollutant.concentration < 0) {
          errors.push(`Pollutant ${code} concentration must be finite and non-negative: ${pollutant.concentration}`);
        }
        if (
          pollutant.subIndex !== undefined &&
          (!isFiniteNumber(pollutant.subIndex) || pollutant.subIndex < 0 || pollutant.subIndex > 1000)
        ) {
          errors.push(`Pollutant ${code} sub-index must be finite and within 0-1000: ${pollutant.subIndex}`);
        }
      }
    }

    return { isValid: errors.length === 0, errors, warnings };
  }
}
