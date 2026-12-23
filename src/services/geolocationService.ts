import { LocationRecord } from '../types';
import { ALL_INDIA_LOCATIONS } from '../data/allIndiaLocations';
import { INDIA_STATES_UTS, IndiaRegion } from '../data/indiaRegions';
import { ODISHA_LOCATIONS } from '../data/odishaLocations';
import { isWithinReverseGeocodeRadius } from './indianAdminLocation';
import { formatCoordLabel } from './globalLocationResolver';

export interface GeolocationPositionResult {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp: number;
}

export type LocatingPhase =
  | 'idle'
  | 'prompting'
  | 'locating'
  | 'refining'
  | 'geocoding'
  | 'success'
  | 'error';

export interface GeocodedAddress {
  country: string;
  countryCode: string;
  state: string;
  stateCode?: string;
  district: string;
  city: string;
  locality?: string;
  streetLine?: string;
  pincode?: string;
  formattedAddress: string;
  addressLookupUnavailable?: boolean;
}

export interface NearestStationResult {
  station: LocationRecord;
  distanceKm: number;
  bearingDeg?: number;
  type: string;
  code: string;
  name: string;
}

export interface ResolvedUserLocation {
  record: LocationRecord;
  rawCoordinates: {
    lat: number;
    lng: number;
    accuracy: number;
    isLowAccuracy?: boolean;
  };
  address: GeocodedAddress;
  nearestStation: NearestStationResult;
  detectedAt: Date;
  source: 'DEVICE_GPS' | 'IP_FALLBACK' | 'MANUAL_SEARCH';
}

export interface GeolocationServiceError {
  code:
    | 'PERMISSION_DENIED'
    | 'POSITION_UNAVAILABLE'
    | 'TIMEOUT'
    | 'UNSUPPORTED'
    | 'INSECURE_CONTEXT'
    | 'PERMISSIONS_POLICY'
    | 'GEOCODING_FAILED'
    | 'LOW_ACCURACY'
    | 'UNKNOWN';
  message: string;
  instruction?: string;
}

export interface DetectUserLocationOptions {
  forceRefresh?: boolean;
  refine?: boolean;
  onCoordinatesAcquired?: (coords: GeolocationPositionResult, phase: 'locating' | 'refining') => void;
}

/**
 * Calculates the Haversine great-circle distance between two geographic points in kilometers
 */
export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Normalizes Indian state and UT names into standard canonical formats
 */
export function normalizeIndianState(rawState: string): string {
  if (!rawState) return '';
  const clean = rawState.trim().toLowerCase();

  if (clean.includes('odisha') || clean.includes('orissa')) return 'Odisha';
  if (clean.includes('delhi') || clean.includes('ncr')) return 'Delhi';
  if (clean.includes('maharashtra')) return 'Maharashtra';
  if (clean.includes('west bengal') || clean.includes('bengal')) return 'West Bengal';
  if (clean.includes('karnataka')) return 'Karnataka';
  if (clean.includes('tamil nadu') || clean.includes('tamilnadu')) return 'Tamil Nadu';
  if (clean.includes('telangana')) return 'Telangana';
  if (clean.includes('andhra')) return 'Andhra Pradesh';
  if (clean.includes('uttar pradesh') || clean === 'up') return 'Uttar Pradesh';
  if (clean.includes('madhya pradesh') || clean === 'mp') return 'Madhya Pradesh';
  if (clean.includes('rajasthan')) return 'Rajasthan';
  if (clean.includes('gujarat')) return 'Gujarat';
  if (clean.includes('bihar')) return 'Bihar';
  if (clean.includes('punjab')) return 'Punjab';
  if (clean.includes('haryana')) return 'Haryana';
  if (clean.includes('kerala')) return 'Kerala';
  if (clean.includes('assam')) return 'Assam';
  if (clean.includes('jharkhand')) return 'Jharkhand';
  if (clean.includes('chhattisgarh') || clean.includes('chattisgarh')) return 'Chhattisgarh';
  if (clean.includes('uttarakhand') || clean.includes('uttaranchal')) return 'Uttarakhand';
  if (clean.includes('himachal')) return 'Himachal Pradesh';
  if (clean.includes('goa')) return 'Goa';
  if (clean.includes('jammu') || clean.includes('kashmir')) return 'Jammu and Kashmir';
  if (clean.includes('ladakh')) return 'Ladakh';
  if (clean.includes('tripura')) return 'Tripura';
  if (clean.includes('meghalaya')) return 'Meghalaya';
  if (clean.includes('manipur')) return 'Manipur';
  if (clean.includes('nagaland')) return 'Nagaland';
  if (clean.includes('mizoram')) return 'Mizoram';
  if (clean.includes('sikkim')) return 'Sikkim';
  if (clean.includes('arunachal')) return 'Arunachal Pradesh';
  if (clean.includes('chandigarh')) return 'Chandigarh';
  if (clean.includes('puducherry') || clean.includes('pondicherry')) return 'Puducherry';
  if (clean.includes('andaman') || clean.includes('nicobar')) return 'Andaman and Nicobar Islands';
  if (clean.includes('lakshadweep')) return 'Lakshadweep';
  if (clean.includes('daman') || clean.includes('diu') || clean.includes('dadra') || clean.includes('nagar haveli'))
    return 'Dadra and Nagar Haveli and Daman and Diu';

  // Check matching against INDIA_STATES_UTS
  const match = INDIA_STATES_UTS.find((s) => s.name.toLowerCase() === clean || clean.includes(s.name.toLowerCase()));
  if (match) return match.name;

  return rawState;
}

class GeolocationService {
  private lastResolvedLocation: ResolvedUserLocation | null = null;
  private pendingRequest: Promise<ResolvedUserLocation> | null = null;
  private requestGeneration = 0;
  private pendingToken = 0;
  private activeWatchId: number | null = null;
  private activeCleanup: (() => void) | null = null;
  private reverseGeocodeCache = new Map<string, { address: GeocodedAddress; cachedAt: number }>();
  private reverseGeocodeInFlight = new Map<string, Promise<GeocodedAddress>>();

  /**
   * Check if Geolocation API is available in current browser environment
   */
  isGeolocationSupported(): boolean {
    return typeof window !== 'undefined' && 'navigator' in window && 'geolocation' in navigator;
  }

  /**
   * Check whether the current origin permits browser geolocation (HTTPS or localhost).
   */
  isSecureOrigin(): boolean {
    if (typeof window === 'undefined') return true;
    if (window.isSecureContext !== false) return true;
    const host = window.location?.hostname || '';
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  }

  /**
   * Stops any active watchPosition refinement and invalidates in-flight callbacks.
   */
  cancelActiveRequest(): void {
    this.requestGeneration += 1;
    if (this.activeCleanup) {
      const cleanup = this.activeCleanup;
      this.activeCleanup = null;
      cleanup();
    } else if (this.activeWatchId !== null && this.isGeolocationSupported()) {
      try {
        navigator.geolocation.clearWatch(this.activeWatchId);
      } catch {
        // Ignore cleanup errors
      }
      this.activeWatchId = null;
    }
    this.pendingRequest = null;
  }

  /**
   * Queries permission state where supported (Chrome/Edge/Firefox)
   */
  async getPermissionStatus(): Promise<PermissionState | 'unsupported'> {
    if (typeof navigator === 'undefined' || !('permissions' in navigator)) {
      return 'unsupported';
    }
    try {
      const result = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      return result.state;
    } catch {
      return 'unsupported';
    }
  }

  /**
   * Acquires fresh high-accuracy device coordinates (`enableHighAccuracy: true`, `maximumAge: 0`,
   * bounded `timeout: 30000`) and optionally refines via a bounded `watchPosition` window,
   * retaining the lowest valid horizontal `accuracy` without any 500m hard rejection.
   */
  private mapGeolocationError(error: GeolocationPositionError): GeolocationServiceError {
    const rawMsg = String(error.message || '').toLowerCase();
    if (rawMsg.includes('permissions policy') || rawMsg.includes('feature policy')) {
      return {
        code: 'PERMISSIONS_POLICY',
        message: 'Location access is blocked by the page permissions policy.',
        instruction:
          'Open MAUSAM directly in a standalone browser tab to allow device location access.',
      };
    }
    if (error.code === error.PERMISSION_DENIED) {
      return {
        code: 'PERMISSION_DENIED',
        message: 'Location permission was denied.',
        instruction:
          'Use the browser address-bar permission icon or Site Settings → Location → Allow, then retry.',
      };
    }
    if (error.code === error.POSITION_UNAVAILABLE) {
      return {
        code: 'POSITION_UNAVAILABLE',
        message: 'Your device could not determine a position.',
        instruction:
          'Enable device location services, check Wi-Fi/network access, or retry outdoors.',
      };
    }
    if (error.code === error.TIMEOUT) {
      return {
        code: 'TIMEOUT',
        message: 'Location request timed out.',
        instruction:
          'Retry. Move closer to a window or enable Wi-Fi/location services for faster positioning.',
      };
    }
    return {
      code: 'UNKNOWN',
      message: error.message || 'Unable to determine your location.',
      instruction: 'Check browser permissions or search for your location manually.',
    };
  }

  private normalizePosition(position: GeolocationPosition): GeolocationPositionResult | null {
    const { latitude, longitude, accuracy, altitude, speed, heading } = position.coords;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null;
    }
    return {
      latitude,
      longitude,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : 0,
      altitude,
      speed,
      heading,
      timestamp: position.timestamp,
    };
  }

  async getCurrentCoordinates(options?: {
    refine?: boolean;
    generation?: number;
    onUpdate?: (coords: GeolocationPositionResult, phase: 'locating' | 'refining') => void;
  }): Promise<GeolocationPositionResult> {
    if (!this.isGeolocationSupported()) {
      throw {
        code: 'UNSUPPORTED',
        message: 'Browser location is unavailable in this context.',
        instruction:
          'Open MAUSAM over HTTPS or localhost and allow location access in browser site settings.',
      } satisfies GeolocationServiceError;
    }

    if (!this.isSecureOrigin()) {
      throw {
        code: 'INSECURE_CONTEXT',
        message: 'Location requires a secure (HTTPS) connection.',
        instruction: 'Open MAUSAM over HTTPS or localhost to use device location.',
      } satisfies GeolocationServiceError;
    }

    const generation = options?.generation ?? this.requestGeneration;
    const shouldRefine = options?.refine !== false;

    const initialFix = await new Promise<GeolocationPositionResult>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const normalized = this.normalizePosition(position);
          if (!normalized) {
            reject({
              code: 'POSITION_UNAVAILABLE',
              message: 'The browser returned invalid coordinates.',
              instruction: 'Try again or select your location manually.',
            } satisfies GeolocationServiceError);
            return;
          }
          resolve(normalized);
        },
        (error) => reject(this.mapGeolocationError(error)),
        {
          enableHighAccuracy: true,
          timeout: 30000,
          maximumAge: 0,
        }
      );
    });

    if (generation !== this.requestGeneration) {
      return initialFix;
    }

    options?.onUpdate?.(initialFix, shouldRefine && initialFix.accuracy > 50 ? 'refining' : 'locating');

    // Skip watch refinement if disabled, already accurate (<= 50m), or API missing.
    if (!shouldRefine || (initialFix.accuracy > 0 && initialFix.accuracy <= 50) || typeof navigator.geolocation.watchPosition !== 'function') {
      return initialFix;
    }

    return new Promise<GeolocationPositionResult>((resolve) => {
      let bestFix = initialFix;
      let settled = false;
      let maxTimer: ReturnType<typeof setTimeout> | null = null;
      let plateauTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (maxTimer) {
          clearTimeout(maxTimer);
          maxTimer = null;
        }
        if (plateauTimer) {
          clearTimeout(plateauTimer);
          plateauTimer = null;
        }
        if (this.activeWatchId !== null) {
          try {
            navigator.geolocation.clearWatch(this.activeWatchId);
          } catch {
            // Ignore cleanup errors
          }
          this.activeWatchId = null;
        }
        if (this.activeCleanup === finish) {
          this.activeCleanup = null;
        }
        resolve(bestFix);
      };

      const resetPlateauTimer = () => {
        if (plateauTimer) clearTimeout(plateauTimer);
        plateauTimer = setTimeout(finish, 6000);
      };

      this.activeCleanup = finish;
      maxTimer = setTimeout(finish, 20000);
      resetPlateauTimer();

      try {
        this.activeWatchId = navigator.geolocation.watchPosition(
          (position) => {
            if (generation !== this.requestGeneration) {
              finish();
              return;
            }
            const next = this.normalizePosition(position);
            if (!next) return;
            const isBetter =
              next.accuracy > 0 && (bestFix.accuracy === 0 || next.accuracy < bestFix.accuracy);
            if (isBetter) {
              bestFix = next;
              options?.onUpdate?.(bestFix, 'refining');
              resetPlateauTimer();
              if (bestFix.accuracy <= 50) {
                finish();
              }
            }
          },
          () => {
            // Preserve the best already-acquired fix if watch refinement errors.
            finish();
          },
          {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0,
          }
        );
      } catch {
        finish();
      }
    });
  }

  /**
   * Performs reverse geocoding via MAUSAM's same-origin `/api/geocode/reverse` gateway first.
   * On failure, preserves the exact GPS coordinates and marks addressLookupUnavailable.
   */
  async reverseGeocode(lat: number, lng: number): Promise<GeocodedAddress> {
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = this.reverseGeocodeCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 10 * 60 * 1000) {
      return cached.address;
    }

    const inFlight = this.reverseGeocodeInFlight.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }

    const task = this.fetchReverseGeocode(lat, lng, cacheKey).finally(() => {
      this.reverseGeocodeInFlight.delete(cacheKey);
    });
    this.reverseGeocodeInFlight.set(cacheKey, task);
    return task;
  }

  private async fetchReverseGeocode(
    lat: number,
    lng: number,
    cacheKey: string
  ): Promise<GeocodedAddress> {
    if (typeof fetch === 'function') {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const params = new URLSearchParams({
          lat: lat.toFixed(6),
          lon: lng.toFixed(6),
        });
        const res = await fetch(`/api/geocode/reverse?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const contentType = res.headers?.get?.('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const payload = await res.json();
          const place = payload?.data || payload;
          if (
            place &&
            place.dataAvailability !== 'COORDINATES_ONLY' &&
            isWithinReverseGeocodeRadius(lat, lng, place?.latitude, place?.longitude, 5)
          ) {
            const countryCode = String(place.countryCode || '').toUpperCase();
            const country = String(place.country || (countryCode === 'IN' ? 'India' : ''));
            const rawState = String(place.state || '');
            const state = countryCode === 'IN' ? normalizeIndianState(rawState) : rawState;
            const locality = String(place.locality || place.name || '').trim();
            const district = String(place.district || locality || '').trim();
            const city = locality || district || formatCoordLabel(lat, lng);
            const pincode = String(place.postcode || '').trim();
            const streetLine = place.streetLine ? String(place.streetLine).trim() : undefined;
            const formattedAddress = String(
              place.displayName ||
                [streetLine, city, district !== city ? district : '', state, pincode, country]
                  .filter(Boolean)
                  .join(', ')
            );

            const resolvedAddr: GeocodedAddress = {
              country,
              countryCode,
              state,
              district: district || city,
              city,
              locality: locality || city,
              streetLine,
              pincode,
              formattedAddress,
            };
            this.reverseGeocodeCache.set(cacheKey, {
              address: resolvedAddr,
              cachedAt: Date.now(),
            });
            return resolvedAddr;
          }
        }
      } catch (err) {
        console.debug('[GeolocationService] Same-origin reverse geocode unavailable:', err);
      }
    }

    // Never fail location acquisition or invent a city name when reverse-geocoding fails.
    const coordName = formatCoordLabel(lat, lng);
    return {
      country: '',
      countryCode: '',
      state: '',
      district: '',
      city: coordName,
      locality: coordName,
      pincode: '',
      formattedAddress: coordName,
      addressLookupUnavailable: true,
    };
  }

  /**
   * Finds the nearest meteorological observation station from the curated IMD AWS network
   */
  findNearestStation(lat: number, lng: number): NearestStationResult {
    const allStations = [...ALL_INDIA_LOCATIONS, ...ODISHA_LOCATIONS];
    let nearest: LocationRecord = allStations[0];
    let minDistance = Infinity;

    for (const st of allStations) {
      if (typeof st.lat === 'number' && typeof st.lng === 'number') {
        const dist = calculateDistanceKm(lat, lng, st.lat, st.lng);
        if (dist < minDistance) {
          minDistance = dist;
          nearest = st;
        }
      }
    }

    const stationCode = nearest.imdStation || `AWS-${nearest.district.substring(0, 3).toUpperCase()}-01`;
    const type = nearest.radarCoverage ? 'IMD Doppler Radar & AWS Observatory' : 'IMD Automatic Weather Station (AWS)';

    return {
      station: nearest,
      distanceKm: minDistance,
      code: stationCode,
      name: nearest.displayName,
      type,
    };
  }

  /**
   * Full end-to-end detection pipeline:
   * 1. Acquire GPS coordinates
   * 2. Reverse-geocode to administrative hierarchy (State/UT, District, City)
   * 3. Calculate nearest valid IMD AWS observation station
   * 4. Build unified LocationRecord for downstream weather pipelines
   */
  async detectUserLocation(
    forceRefreshOrOptions: boolean | DetectUserLocationOptions = false
  ): Promise<ResolvedUserLocation> {
    const opts: DetectUserLocationOptions =
      typeof forceRefreshOrOptions === 'boolean'
        ? { forceRefresh: forceRefreshOrOptions }
        : forceRefreshOrOptions;
    const forceRefresh = Boolean(opts.forceRefresh);

    // Reuse in-flight request only for non-forced callers
    if (this.pendingRequest && !forceRefresh) {
      return this.pendingRequest;
    }

    // Return recent memory cache only when not explicitly forcing a refresh
    if (!forceRefresh && this.lastResolvedLocation) {
      const ageMs = Date.now() - this.lastResolvedLocation.detectedAt.getTime();
      if (ageMs < 120000) {
        return this.lastResolvedLocation;
      }
    }

    // Cancel any previous watch before beginning a fresh explicit request
    if (forceRefresh && this.activeCleanup) {
      this.activeCleanup();
    }

    const generation = ++this.requestGeneration;
    const token = generation;

    const requestPromise = (async (): Promise<ResolvedUserLocation> => {
      try {
        // Strictly use actual browser device coordinates — never substitute an IP/ISP gateway city.
        const coords = await this.getCurrentCoordinates({
          refine: opts.refine,
          generation,
          onUpdate: opts.onCoordinatesAcquired,
        });
        const resolvedSource: 'DEVICE_GPS' = 'DEVICE_GPS';

        const address = await this.reverseGeocode(coords.latitude, coords.longitude);
        const nearest = this.findNearestStation(coords.latitude, coords.longitude);

        const isIndia = address.countryCode === 'IN';
        const effectiveCity =
          address.city && address.city !== 'Local Station'
            ? address.city
            : formatCoordLabel(coords.latitude, coords.longitude);
        const effectiveState = address.state || '';
        const effectiveCountry = address.country || '';

        const isCoastal =
          isIndia &&
          (nearest.station.coastalStatus === 'coastal' ||
            ['Odisha', 'Goa', 'Kerala', 'Tamil Nadu', 'Andhra Pradesh', 'Maharashtra', 'Gujarat', 'West Bengal'].includes(
              effectiveState
            ));

        const locationId = `gps-${coords.latitude.toFixed(5)}-${coords.longitude.toFixed(5)}`;
        const isLowAccuracy = coords.accuracy > 1000;
        const record: LocationRecord = {
          id: locationId,
          city: effectiveCity,
          locality: address.locality || effectiveCity,
          streetLine: address.streetLine,
          district: address.district || effectiveCity,
          state: effectiveState,
          country: effectiveCountry,
          lat: coords.latitude,
          lng: coords.longitude,
          pincode: address.pincode,
          accuracyMeters: coords.accuracy,
          timezone: isIndia ? 'Asia/Kolkata' : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          displayName: [effectiveCity, address.district !== effectiveCity ? address.district : '', effectiveState]
            .filter(Boolean)
            .join(', '),
          elevation: nearest.distanceKm <= 250 ? (nearest.station.elevation || '45m ASL') : undefined,
          weatherStation: address.addressLookupUnavailable
            ? `${formatCoordLabel(coords.latitude, coords.longitude)} (Address lookup unavailable)`
            : `${effectiveCity} (Device location)`,
          imdStation: isIndia && nearest.distanceKm <= 250 ? nearest.code : null,
          radarCoverage: isIndia && nearest.distanceKm <= 250 ? nearest.station.radarCoverage : null,
          coastalStatus: isCoastal ? 'coastal' : 'inland',
          isPrimary: true,
        };

        const result: ResolvedUserLocation = {
          record,
          rawCoordinates: {
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: coords.accuracy,
            isLowAccuracy,
          },
          address: {
            ...address,
            city: effectiveCity,
            state: effectiveState,
            country: effectiveCountry,
          },
          nearestStation: nearest,
          detectedAt: new Date(),
          source: resolvedSource,
        };

        // Only commit cache/storage if no newer request superseded this one
        if (generation === this.requestGeneration) {
          this.lastResolvedLocation = result;
          this.saveLocationLocally(result);
        }
        return result;
      } finally {
        if (this.pendingToken === token) {
          this.pendingRequest = null;
        }
      }
    })();

    this.pendingToken = token;
    this.pendingRequest = requestPromise;
    return requestPromise;
  }

  /**
   * Save detected location to localStorage for convenience
   */
  private saveLocationLocally(resolved: ResolvedUserLocation): void {
    try {
      localStorage.setItem('mausam_detected_location', JSON.stringify({
        record: resolved.record,
        rawCoordinates: resolved.rawCoordinates,
        address: resolved.address,
        nearestStation: resolved.nearestStation,
        detectedAt: resolved.detectedAt.toISOString(),
        source: resolved.source,
      }));
      localStorage.setItem('mausam_selected_location_id', resolved.record.id);
      localStorage.setItem('mausam_location_source', 'DEVICE_GPS');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('mausam_location_changed', {
            detail: {
              id: resolved.record.id,
              state: resolved.record.state,
              city: resolved.record.city,
              record: resolved.record,
            },
          })
        );
      }
    } catch {
      // Ignore in restricted iframe
    }
  }

  /**
   * Get previously detected location if available
   */
  getSavedDetectedLocation(): ResolvedUserLocation | null {
    try {
      const data = localStorage.getItem('mausam_detected_location');
      if (data) {
        const parsed = JSON.parse(data);
        return {
          ...parsed,
          detectedAt: new Date(parsed.detectedAt),
        };
      }
    } catch {
      // Ignore
    }
    return null;
  }

  /**
   * Clears saved location from browser storage
   */
  clearSavedLocation(): void {
    this.lastResolvedLocation = null;
    try {
      localStorage.removeItem('mausam_detected_location');
      localStorage.removeItem('mausam_location_source');
    } catch {
      // Ignore
    }
  }
}

export const geolocationService = new GeolocationService();
