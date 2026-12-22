// ====================================================================
// MAUSAM - Observation Instruments Educational Reference
// Invented live telemetry readings and operational flight statuses have
// been removed. This module provides factual reference specifications.
// ====================================================================

export interface InstrumentReference {
  id: string;
  name: string;
  measures: string;
  unit: string;
  method: string;
  forecastingRole: string;
  officialSource: string;
  liveFeedConnected: boolean;
}

export const FORECASTING_TOOLS: InstrumentReference[] = [
  {
    id: 'weather-satellites',
    name: 'Geostationary Weather Satellites',
    measures: 'Cloud-top thermal infrared, visible reflectance, and water vapor plumes',
    unit: '°C (Brightness Temp) / Albedo %',
    method: 'Multi-spectral orbital imaging from ~35,786 km altitude',
    forecastingRole: 'Tracks synoptic cloud bands, cyclones, and large-scale moisture transport.',
    officialSource: 'ISRO MOSDAC (INSAT-3D / 3DR / 3DS)',
    liveFeedConnected: false,
  },
  {
    id: 'doppler-radar',
    name: 'Doppler Weather Radar (DWR)',
    measures: 'Precipitation reflectivity and radial wind velocity',
    unit: 'dBZ / m/s',
    method: 'Pulsed microwave backscatter across S-Band and X-Band sweeps',
    forecastingRole: 'Monitors convective storm cores, heavy rain bands, and low-level wind shear.',
    officialSource: 'IMD Doppler Radar Network / RainViewer',
    liveFeedConnected: true,
  },
  {
    id: 'radiosondes',
    name: 'Radiosondes (Upper-Air Soundings)',
    measures: 'Vertical profiles of pressure, temperature, humidity, and wind',
    unit: 'hPa / °C / % RH / kt',
    method: 'Balloon-borne telemetry launched typically at 00:00 and 12:00 UTC',
    forecastingRole: 'Provides thermodynamic sounding data assimilated into global NWP models.',
    officialSource: 'WMO / IMD Upper-Air Network',
    liveFeedConnected: false,
  },
  {
    id: 'barometers',
    name: 'Barometers',
    measures: 'Surface atmospheric pressure and synoptic pressure tendency',
    unit: 'hPa (mb)',
    method: 'Precision digital piezoresistive or aneroid sensors at standard elevation',
    forecastingRole: 'Detects approaching low-pressure systems, troughs, and frontal passages.',
    officialSource: 'WMO Surface Observing Standards',
    liveFeedConnected: false,
  },
  {
    id: 'anemometers',
    name: 'Anemometers & Wind Vanes',
    measures: 'Surface wind speed, gusts, and direction vector',
    unit: 'km/h / kt / degrees',
    method: 'Ultrasonic 2D/3D acoustic or rotating cup sensors mounted at 10m AGL',
    forecastingRole: 'Supports gale advisories, aviation safety, and dispersion modeling.',
    officialSource: 'WMO Guide to Meteorological Instruments',
    liveFeedConnected: false,
  },
  {
    id: 'hygrometers',
    name: 'Hygrometers & Psychrometers',
    measures: 'Atmospheric water vapor, relative humidity, and dew point',
    unit: '% RH / °C (Dew Point)',
    method: 'Thin-film capacitive sensors or wet/dry-bulb psychrometry',
    forecastingRole: 'Informs fog potential, heat index calculation, and convective instability.',
    officialSource: 'WMO Surface Observing Standards',
    liveFeedConnected: false,
  },
];
