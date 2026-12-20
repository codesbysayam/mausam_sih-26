import test from 'node:test';
import assert from 'node:assert/strict';
import { WeatherValidator } from '../server/validation/weatherValidator';

const validLocation = {
  id: 'test',
  name: 'Bhubaneswar',
  country: 'India',
  latitude: 20.2961,
  longitude: 85.8245,
};

test('observation validator rejects non-finite measurements but accepts legitimate zero values', () => {
  const base = {
    location: validLocation,
    observedAt: new Date().toISOString(),
    temperature: 0,
    feelsLike: 0,
    humidity: 0,
    dewPoint: 0,
    pressure: 1013,
    windSpeed: 0,
    windDirection: 'N',
    windDirectionDegrees: 0,
    windGust: 0,
    visibility: 0,
    cloudCover: 0,
    precipitation: 0,
    rainfall24h: 0,
    uvIndex: 0,
  } as any;

  assert.equal(WeatherValidator.validateObservation(base).isValid, true);
  for (const [field, value] of [
    ['precipitation', Number.POSITIVE_INFINITY],
    ['rainfall24h', Number.NaN],
    ['humidity', Number.NEGATIVE_INFINITY],
    ['uvIndex', Number.NaN],
    ['windDirectionDegrees', 360],
  ] as const) {
    const result = WeatherValidator.validateObservation({ ...base, [field]: value } as any);
    assert.equal(result.isValid, false, `${field} should be rejected`);
  }
});

test('forecast validator rejects NaN, Infinity, out-of-range probability, and inverted daily temperature ranges', () => {
  const baseHourly = {
    time: new Date().toISOString(),
    temperature: 25,
    feelsLike: 26,
    humidity: 60,
    precipitationProbability: 20,
    precipitation: 0,
    weatherCode: 1,
    condition: 'Clear',
    windSpeed: 5,
  };
  const baseDaily = {
    date: new Date().toISOString().slice(0, 10),
    tempMax: 30,
    tempMin: 20,
    weatherCode: 1,
    condition: 'Clear',
    precipitationSum: 0,
    precipitationProbabilityMax: 20,
    windSpeedMax: 10,
    uvIndexMax: 5,
  };
  const valid = { hourly: [baseHourly], daily: [baseDaily] } as any;
  assert.equal(WeatherValidator.validateForecast(valid).isValid, true);

  const invalidHourly = WeatherValidator.validateForecast({
    hourly: [{ ...baseHourly, temperature: Number.NaN, precipitation: Number.POSITIVE_INFINITY }],
    daily: [baseDaily],
  } as any);
  assert.equal(invalidHourly.isValid, false);
  assert.ok(invalidHourly.errors.some((error) => error.includes('temperature')));
  assert.ok(invalidHourly.errors.some((error) => error.includes('precipitation')));

  const invalidDaily = WeatherValidator.validateForecast({
    hourly: [baseHourly],
    daily: [{ ...baseDaily, tempMin: 35, tempMax: 30, precipitationProbabilityMax: 120 }],
  } as any);
  assert.equal(invalidDaily.isValid, false);
  assert.ok(invalidDaily.errors.some((error) => error.includes('minimum temperature')));
  assert.ok(invalidDaily.errors.some((error) => error.includes('precipitationProbabilityMax')));
});

test('AQI validator rejects non-finite pollutant concentrations and sub-indices', () => {
  const result = WeatherValidator.validateAQI({
    aqi: 42,
    pollutants: {
      pm25: { code: 'pm25', label: 'PM2.5', concentration: Number.NaN, unit: 'µg/m³' },
      pm10: { code: 'pm10', label: 'PM10', concentration: 12, unit: 'µg/m³', subIndex: Number.POSITIVE_INFINITY },
    },
  } as any);
  assert.equal(result.isValid, false);
  assert.equal(result.errors.length, 2);
});
