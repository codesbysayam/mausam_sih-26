import type { HistoricalClimateDataset } from '../types/historicalClimate';

export function validateHistoricalClimateDataset(
  dataset: HistoricalClimateDataset
): string[] {
  const errors: string[] = [];

  if (!dataset.id || !dataset.name || !dataset.region) {
    errors.push('Dataset identity is incomplete.');
  }

  if (!dataset.provenance?.provider || !dataset.provenance?.datasetName) {
    errors.push('Authoritative dataset provenance is missing.');
  }

  if (!dataset.provenance?.retrievalDate) {
    errors.push('Dataset retrieval date is missing.');
  }

  if (dataset.records.length === 0) {
    errors.push('No verified historical records are loaded.');
  }

  const seenYears = new Set<number>();

  for (const record of dataset.records) {
    if (
      !Number.isInteger(record.year) ||
      record.year < dataset.provenance.coverageStart ||
      record.year > dataset.provenance.coverageEnd
    ) {
      errors.push(`Invalid year: ${record.year}`);
    }

    if (seenYears.has(record.year)) {
      errors.push(`Duplicate year: ${record.year}`);
    }

    seenYears.add(record.year);

    if (!record.source || !record.datasetId) {
      errors.push(`Missing provenance for ${record.year}.`);
    }

    if (record.verified !== true) {
      errors.push(`Unverified historical record: ${record.year}.`);
    }

    for (const value of [
      record.tempAnomalyC,
      record.rainfallDeparturePct,
      record.monsoonDeparturePct,
    ]) {
      if (value !== null && !Number.isFinite(value)) {
        errors.push(`Invalid numeric value in ${record.year}.`);
      }
    }
  }

  return errors;
}
