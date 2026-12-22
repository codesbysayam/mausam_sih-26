export interface HistoricalClimateRecord {
  year: number;
  tempAnomalyC: number | null;
  rainfallDeparturePct: number | null;
  monsoonDeparturePct: number | null;
  source: string;
  sourceUrl?: string;
  datasetId: string;
  publishedAt?: string;
  verified: boolean;
}

export interface HistoricalClimateDataset {
  id: string;
  name: string;
  region: string;
  baselinePeriod: string;
  records: HistoricalClimateRecord[];
  provenance: {
    provider: string;
    datasetName: string;
    sourceUrl?: string;
    retrievalDate: string;
    coverageStart: number;
    coverageEnd: number;
  };
}
