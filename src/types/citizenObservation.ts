export type CitizenObservationStatus =
  | 'draft'
  | 'submitted'
  | 'received'
  | 'under_review'
  | 'verified'
  | 'rejected';

export interface CitizenObservationRecord {
  id: string;
  event: string;
  location: string;
  latitude: number;
  longitude: number;
  observedAt: string;
  submittedAt?: string;
  details: string;
  status: CitizenObservationStatus;
  verificationSource?: string;
  verificationTimestamp?: string;
}
