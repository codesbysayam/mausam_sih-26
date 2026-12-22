export interface EnvironmentalObservation {
  timestamp: string;
  pm25: number | null;
  humidity: number | null;
  temperature: number | null;
  source: string | null;
}

export interface EnvironmentalSummaryUnavailable {
  status: 'UNAVAILABLE';
  message: string;
  count: 0;
  meanPm25: null;
  latest: null;
}

export interface EnvironmentalSummaryAvailable {
  status: 'AVAILABLE';
  count: number;
  meanPm25: number;
  latest: EnvironmentalObservation;
}

export type EnvironmentalSummary =
  | EnvironmentalSummaryUnavailable
  | EnvironmentalSummaryAvailable;

export function summarizeEnvironmentalObservations(
  observations: EnvironmentalObservation[]
): EnvironmentalSummary {
  const valid = observations.filter(
    (item) =>
      Number.isFinite(Date.parse(item.timestamp)) &&
      typeof item.pm25 === 'number' &&
      Number.isFinite(item.pm25)
  );

  if (valid.length === 0) {
    return {
      status: 'UNAVAILABLE',
      message: 'No valid PM2.5 observations are available.',
      count: 0,
      meanPm25: null,
      latest: null,
    };
  }

  const sorted = [...valid].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)
  );

  const meanPm25 =
    valid.reduce((sum, item) => sum + item.pm25!, 0) / valid.length;

  return {
    status: 'AVAILABLE',
    count: valid.length,
    meanPm25: Number(meanPm25.toFixed(1)),
    latest: sorted[sorted.length - 1],
  };
}
