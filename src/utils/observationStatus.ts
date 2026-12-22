import type { CitizenObservationRecord, CitizenObservationStatus } from '../types/citizenObservation';

/**
 * Only observations that are explicitly marked verified with a named reviewing authority
 * and verification timestamp may be treated as verified records in the interface.
 */
export function canMarkVerified(observation: Partial<CitizenObservationRecord>): boolean {
  return (
    observation.status === 'verified' &&
    typeof observation.verificationSource === 'string' &&
    observation.verificationSource.trim().length > 0 &&
    typeof observation.verificationTimestamp === 'string' &&
    observation.verificationTimestamp.trim().length > 0
  );
}

export const CITIZEN_OBSERVATION_STATUS_LABEL: Record<CitizenObservationStatus, string> = {
  draft: 'Local Draft',
  submitted: 'Submitted',
  received: 'Received',
  under_review: 'Under Review',
  verified: 'Verified',
  rejected: 'Not Accepted',
};

export function formatObservationStatusLabel(
  observation: Partial<CitizenObservationRecord>
): string {
  if (observation.status === 'verified' && !canMarkVerified(observation)) {
    return 'Unverified';
  }
  return observation.status
    ? CITIZEN_OBSERVATION_STATUS_LABEL[observation.status]
    : 'Unverified';
}
