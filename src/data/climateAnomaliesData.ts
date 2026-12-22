// ====================================================================
// MAUSAM - Historical Climate Anomalies Data Gate
// Synthetic sinusoidal interpolation and derived state-level series
// have been removed. Only verified, source-backed records passing
// validateHistoricalClimateDataset() are permitted in charts.
// ====================================================================

import type { HistoricalClimateDataset } from '../types/historicalClimate';
import { validateHistoricalClimateDataset } from '../utils/validateHistoricalClimate';

export interface AnnualClimateRecord {
  year: number;
  tempAnomalyC: number;
  tempRolling10C: number | null;
  rainfallDeparturePct: number;
  rainfallRolling10Pct: number | null;
  monsoonDeparturePct: number;
}

export interface ClimateRegionDataset {
  id: string;
  name: string;
  scope: 'national' | 'state';
  baselineTempC: number | null;
  lpaRainfallMm: number | null;
  warmingRatePerDecadeC: number | null;
  notes: string;
  verified: boolean;
  dataStatus: 'VERIFIED' | 'UNAVAILABLE';
  unavailableReason?: string;
  records: AnnualClimateRecord[];
  provenance: HistoricalClimateDataset['provenance'];
}

export interface ClimateSummaryStats {
  startYear: number | null;
  endYear: number | null;
  decadalTempTrendC: number | null;
  meanTempAnomalyC: number | null;
  warmestYear: { year: number; tempAnomalyC: number } | null;
  coolestYear: { year: number; tempAnomalyC: number } | null;
  meanRainDeparturePct: number | null;
  wettestYear: { year: number; rainfallDeparturePct: number } | null;
  driestYear: { year: number; rainfallDeparturePct: number } | null;
  deficitYearsCount: number;
  excessYearsCount: number;
}

const UNAVAILABLE_PROVENANCE: HistoricalClimateDataset['provenance'] = {
  provider: 'Pending authoritative IMD / IITM Pune dataset connection',
  datasetName: 'No verified annual series loaded',
  retrievalDate: '',
  coverageStart: 1951,
  coverageEnd: 2025,
};

/**
 * Authoritative verified dataset container. Remains empty until an
 * independently verified IMD / IITM Pune machine-readable dataset is imported.
 */
export const VERIFIED_NATIONAL_CLIMATE_SOURCE: HistoricalClimateDataset = {
  id: 'all-india-pending',
  name: 'All-India National Average',
  region: 'India',
  baselinePeriod: '1961–1990 WMO Baseline',
  records: [],
  provenance: UNAVAILABLE_PROVENANCE,
};

export const HISTORICAL_CLIMATE_VALIDATION_ERRORS: string[] =
  validateHistoricalClimateDataset(VERIFIED_NATIONAL_CLIMATE_SOURCE);

/**
 * Computes exact OLS linear regression warming rate (°C/decade) and extreme
 * departure milestones over verified records. Returns null metrics when empty
 * rather than fabricating defaults.
 */
export function computeClimateSummary(
  records: AnnualClimateRecord[]
): ClimateSummaryStats {
  if (records.length === 0) {
    return {
      startYear: null,
      endYear: null,
      decadalTempTrendC: null,
      meanTempAnomalyC: null,
      warmestYear: null,
      coolestYear: null,
      meanRainDeparturePct: null,
      wettestYear: null,
      driestYear: null,
      deficitYearsCount: 0,
      excessYearsCount: 0,
    };
  }

  const n = records.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  let sumRain = 0;
  let deficitYearsCount = 0;
  let excessYearsCount = 0;

  let warmest = records[0];
  let coolest = records[0];
  let wettest = records[0];
  let driest = records[0];

  for (const r of records) {
    sumX += r.year;
    sumY += r.tempAnomalyC;
    sumXY += r.year * r.tempAnomalyC;
    sumXX += r.year * r.year;
    sumRain += r.rainfallDeparturePct;

    if (r.rainfallDeparturePct <= -10) deficitYearsCount += 1;
    if (r.rainfallDeparturePct >= 10) excessYearsCount += 1;

    if (r.tempAnomalyC > warmest.tempAnomalyC) warmest = r;
    if (r.tempAnomalyC < coolest.tempAnomalyC) coolest = r;
    if (r.rainfallDeparturePct > wettest.rainfallDeparturePct) wettest = r;
    if (r.rainfallDeparturePct < driest.rainfallDeparturePct) driest = r;
  }

  const denom = n * sumXX - sumX * sumX;
  const slopePerYear = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;

  return {
    startYear: records[0].year,
    endYear: records[records.length - 1].year,
    decadalTempTrendC: Math.round(slopePerYear * 10 * 100) / 100,
    meanTempAnomalyC: Math.round((sumY / n) * 100) / 100,
    warmestYear: { year: warmest.year, tempAnomalyC: warmest.tempAnomalyC },
    coolestYear: { year: coolest.year, tempAnomalyC: coolest.tempAnomalyC },
    meanRainDeparturePct: Math.round((sumRain / n) * 10) / 10,
    wettestYear: { year: wettest.year, rainfallDeparturePct: wettest.rainfallDeparturePct },
    driestYear: { year: driest.year, rainfallDeparturePct: driest.rainfallDeparturePct },
    deficitYearsCount,
    excessYearsCount,
  };
}

export const NATIONAL_CLIMATE_DATASET: ClimateRegionDataset = {
  id: 'all-india',
  name: 'All-India National Average',
  scope: 'national',
  baselineTempC: null,
  lpaRainfallMm: null,
  warmingRatePerDecadeC: null,
  notes:
    'Synthetic sinusoidal and interpolated historical climate series have been removed. Connect a verified IMD / IITM Pune dataset to display official multi-decadal anomaly charts.',
  verified: false,
  dataStatus: 'UNAVAILABLE',
  unavailableReason:
    HISTORICAL_CLIMATE_VALIDATION_ERRORS.join(' ') ||
    'No verified historical climate records are currently connected.',
  records: [],
  provenance: UNAVAILABLE_PROVENANCE,
};

const STATE_METADATA: Array<{ id: string; name: string; notes: string }> = [
  { id: 'odisha', name: 'Odisha', notes: 'Bay of Bengal synoptic depressions modulate coastal & interior rainfall.' },
  { id: 'maharashtra', name: 'Maharashtra', notes: 'Contrast between Konkan Western Ghats rainfall and Marathwada / Vidarbha interior.' },
  { id: 'delhi', name: 'Delhi', notes: 'Urban heat island and western disturbance influences across NCR.' },
  { id: 'kerala', name: 'Kerala', notes: 'Southwest monsoon onset gateway along the Malabar Coast.' },
  { id: 'rajasthan', name: 'Rajasthan', notes: 'Arid and semi-arid margin with wide inter-annual rainfall variance.' },
  { id: 'tamil-nadu', name: 'Tamil Nadu', notes: 'Northeast monsoon (OND) contributes substantially to annual rainfall.' },
  { id: 'west-bengal', name: 'West Bengal', notes: 'Gangetic delta and sub-Himalayan corridor influenced by monsoon trough oscillations.' },
  { id: 'gujarat', name: 'Gujarat', notes: 'Arabian Sea moisture surges and cyclonic systems affect multi-year rainfall.' },
  { id: 'uttar-pradesh', name: 'Uttar Pradesh', notes: 'Indo-Gangetic plain with distinct monsoon and winter regimes.' },
  { id: 'karnataka', name: 'Karnataka', notes: 'Coastal Malnad surplus contrasts with interior North Karnataka.' },
  { id: 'assam', name: 'Assam', notes: 'Brahmaputra basin receives high pre-monsoon and monsoon precipitation.' },
  { id: 'himachal-pradesh', name: 'Himachal Pradesh', notes: 'Western Himalayan topography drives strong elevation-based climate gradients.' },
];

export const STATE_CLIMATE_DATASETS: ClimateRegionDataset[] = STATE_METADATA.map((meta) => ({
  id: meta.id,
  name: meta.name,
  scope: 'state',
  baselineTempC: null,
  lpaRainfallMm: null,
  warmingRatePerDecadeC: null,
  notes: `${meta.notes} State-level historical series are unavailable until verified IMD station records are connected.`,
  verified: false,
  dataStatus: 'UNAVAILABLE',
  unavailableReason: 'Derived synthetic state-level series were removed; verified IMD/IITM records required.',
  records: [],
  provenance: UNAVAILABLE_PROVENANCE,
}));

export function resolveClimateStateDataset(stateName?: string | null): ClimateRegionDataset {
  if (!stateName) return STATE_CLIMATE_DATASETS[0];
  const q = stateName.toLowerCase().trim();
  const match = STATE_CLIMATE_DATASETS.find(
    (s) =>
      s.name.toLowerCase() === q ||
      s.id === q ||
      q.includes(s.name.toLowerCase()) ||
      s.name.toLowerCase().includes(q)
  );
  return match || STATE_CLIMATE_DATASETS[0];
}
