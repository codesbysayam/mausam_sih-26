import { WeatherEventType, DamageAssessmentType } from '../types';

export type CitizenObservationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'RECEIVED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED';

export interface CitizenObservation {
  id: string;
  event: WeatherEventType;
  location: string;
  latitude: number;
  longitude: number;
  observedAt: string;
  submittedAt?: string;
  details: string;
  damage?: DamageAssessmentType;
  status: CitizenObservationStatus;
  verificationSource?: string;
  verificationTimestamp?: string;
}

export const OBSERVATION_MESSAGES: Record<CitizenObservationStatus, string> = {
  DRAFT: 'Observation has not been submitted.',
  SUBMITTED: 'Observation submitted to MAUSAM.',
  RECEIVED: 'Observation received by the MAUSAM server.',
  UNDER_REVIEW: 'Observation is awaiting verification.',
  VERIFIED: 'Observation verified by the named reviewing authority.',
  REJECTED: 'Observation was not accepted.',
};

export const WEATHER_EVENT_OPTIONS: { type: WeatherEventType; icon: string; description: string; color: string }[] = [
  { type: 'Rain', icon: 'rainy', description: 'Moderate to steady continuous downpour', color: '#3B82F6' },
  { type: 'Drizzle', icon: 'water_drop', description: 'Fine light mist or small water droplets', color: '#93C5FD' },
  { type: 'Thunder / Lightning', icon: 'thunderstorm', description: 'Audible thunderclaps with lightning discharges', color: '#60A5FA' },
  { type: 'Hailstorm', icon: 'grain', description: 'Ice pellets or hailstones striking ground', color: '#93C5FD' },
  { type: 'Dust Storm', icon: 'air', description: 'High winds carrying thick dust / sand wall', color: '#F97316' },
  { type: 'Fog', icon: 'foggy', description: 'Dense ground-level cloud reducing visibility < 200m', color: '#94A3B8' },
  { type: 'Snow', icon: 'ac_unit', description: 'Snowfall or sleet precipitation', color: '#E2E8F0' },
  { type: 'Gusty Wind', icon: 'cyclone', description: 'Sudden high-velocity squalls and strong winds', color: '#F59E0B' },
];

export const DAMAGE_OPTIONS: DamageAssessmentType[] = [
  'None / Nil',
  'Minor tree branch breakage',
  'Power line / Utility disruption',
  'Structural roof / wall damage',
  'Crop lodging / field flooding',
  'Severe infrastructural damage',
];

// Fabricated pre-filled "Verified by IMD" reports have been removed.
// Only genuine backend-persisted submissions should populate this feed.
export const INITIAL_CROWDSOURCE_REPORTS: CitizenObservation[] = [];
