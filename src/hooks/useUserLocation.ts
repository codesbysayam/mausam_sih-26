import { useState, useCallback, useEffect } from 'react';
import { LocationRecord } from '../types';
import { locationService } from '../services/locationService';
import {
  geolocationService,
  ResolvedUserLocation,
  GeolocationServiceError,
  NearestStationResult,
} from '../services/geolocationService';
import { reverseGeocodeExact } from '../services/locationAndPoi';

export type LocatingPhase =
  | 'idle'
  | 'prompting'
  | 'locating'
  | 'geocoding'
  | 'success'
  | 'error';

export interface UseUserLocationReturn {
  selectedLocation: LocationRecord;
  locationSource: 'DEVICE_GPS' | 'MANUAL_SEARCH';
  isLocating: boolean;
  locatePhase: LocatingPhase;
  locateError: GeolocationServiceError | null;
  accuracyMeters: number | null;
  lastDetectedAt: Date | null;
  nearestStationInfo: NearestStationResult | null;
  isGeolocationSupported: boolean;
  detectLocation: (forceRefresh?: boolean) => Promise<LocationRecord | null>;
  selectLocation: (loc: LocationRecord, source?: 'DEVICE_GPS' | 'MANUAL_SEARCH') => void;
  clearSavedLocation: () => void;
  resetError: () => void;
}

export function useUserLocation(
  onLocationChanged?: (loc: LocationRecord) => void
): UseUserLocationReturn {
  const [selectedLocation, setSelectedLocationState] = useState<LocationRecord>(() =>
    locationService.getSelectedLocation()
  );

  const [locationSource, setLocationSource] = useState<'DEVICE_GPS' | 'MANUAL_SEARCH'>(() =>
    locationService.getLocationSource()
  );

  const [isLocating, setIsLocating] = useState(false);
  const [locatePhase, setLocatePhase] = useState<LocatingPhase>('idle');
  const [locateError, setLocateError] = useState<GeolocationServiceError | null>(null);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(() => {
    const saved = geolocationService.getSavedDetectedLocation();
    return saved ? saved.rawCoordinates.accuracy : null;
  });
  const [lastDetectedAt, setLastDetectedAt] = useState<Date | null>(() => {
    const saved = geolocationService.getSavedDetectedLocation();
    return saved ? saved.detectedAt : null;
  });
  const [nearestStationInfo, setNearestStationInfo] = useState<NearestStationResult | null>(() => {
    const saved = geolocationService.getSavedDetectedLocation();
    return saved ? saved.nearestStation : null;
  });

  const isGeolocationSupported = geolocationService.isGeolocationSupported();

  // Auto-correct any previously saved DEVICE_GPS location whose city collapsed to a broad metro/wrong borough name
  useEffect(() => {
    if (locationSource !== 'DEVICE_GPS' || !selectedLocation?.id?.startsWith('gps-')) return;
    if (!Number.isFinite(selectedLocation.lat) || !Number.isFinite(selectedLocation.lng)) return;

    const controller = new AbortController();
    let active = true;

    reverseGeocodeExact(selectedLocation.lat, selectedLocation.lng, controller.signal)
      .then((exact) => {
        if (!active || !exact?.name) return;
        // Never overwrite if the user manually switched location while this lookup was in flight
        if (locationService.getLocationSource() !== 'DEVICE_GPS') return;
        const currentCity = (selectedLocation.city || '').trim().toLowerCase();
        const exactLocality = exact.suburbOrLocality.trim();
        const exactDistrict = exact.district.trim();
        const exactState = exact.state.trim();
        const needsMetadataUpdate =
          (!selectedLocation.streetLine && Boolean(exact.streetLine)) ||
          (!selectedLocation.pincode && Boolean(exact.postcode)) ||
          (!selectedLocation.locality && Boolean(exactLocality));
        if (exactLocality.toLowerCase() === currentCity && !needsMetadataUpdate) return;

        const refined: LocationRecord = {
          ...selectedLocation,
          city: exactLocality,
          locality: exactLocality,
          streetLine: exact.streetLine || selectedLocation.streetLine,
          district: exactDistrict || selectedLocation.district,
          state: exactState || selectedLocation.state,
          pincode: exact.postcode || selectedLocation.pincode,
          country: exact.country || selectedLocation.country,
          name: exact.displayLabel,
          displayName: exact.displayLabel,
        };
        const updated = locationService.setSelectedLocation(refined, 'DEVICE_GPS');
        setSelectedLocationState(updated);
        if (onLocationChanged) {
          onLocationChanged(updated);
        }
      })
      .catch(() => {
        // Ignore abort / offline errors gracefully
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const resetError = useCallback(() => {
    setLocateError(null);
    setLocatePhase('idle');
  }, []);

  const selectLocation = useCallback(
    (loc: LocationRecord, source: 'DEVICE_GPS' | 'MANUAL_SEARCH' = 'MANUAL_SEARCH') => {
      const updated = locationService.setSelectedLocation(loc, source);
      setSelectedLocationState(updated);
      setLocationSource(source);
      resetError();
      if (source === 'MANUAL_SEARCH') {
        setAccuracyMeters(null);
      }
      if (onLocationChanged) {
        onLocationChanged(updated);
      }
    },
    [onLocationChanged, resetError]
  );

  const detectLocation = useCallback(
    async (forceRefresh = false): Promise<LocationRecord | null> => {
      if (!isGeolocationSupported) {
        const err: GeolocationServiceError = {
          code: 'UNSUPPORTED',
          message: 'Browser Geolocation is not supported in this environment.',
          instruction: 'Please select or search your city manually.',
        };
        setLocateError(err);
        setLocatePhase('error');
        return null;
      }

      setIsLocating(true);
      setLocatePhase('locating');
      setLocateError(null);

      try {
        setLocatePhase('locating');
        const resolved: ResolvedUserLocation = await geolocationService.detectUserLocation(forceRefresh);

        const fixAccuracy = resolved.rawCoordinates.accuracy;
        const isIpFallback = resolved.source === 'IP_FALLBACK';
        const hasLockedStation =
          locationSource === 'MANUAL_SEARCH' ||
          (typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters <= 500);
        if (
          !forceRefresh &&
          !isIpFallback &&
          hasLockedStation &&
          typeof fixAccuracy === 'number' &&
          Number.isFinite(fixAccuracy) &&
          fixAccuracy > 500
        ) {
          setLocateError({
            code: 'LOW_ACCURACY',
            message: `Coarse GPS fix (±${Math.round(fixAccuracy)}m) ignored to keep your pinned location.`,
            instruction: 'Move outdoors for a stronger GPS lock, search by name, or click the map to drop an exact pin.',
          });
          setLocatePhase('error');
          return selectedLocation;
        }

        setLocatePhase('geocoding');
        await new Promise((r) => setTimeout(r, 120));

        setAccuracyMeters(isIpFallback ? null : fixAccuracy);
        setLastDetectedAt(resolved.detectedAt);
        setNearestStationInfo(resolved.nearestStation);
        setLocationSource('DEVICE_GPS');

        const updated = locationService.setSelectedLocation(resolved.record, 'DEVICE_GPS');
        setSelectedLocationState(updated);
        setLocatePhase('success');

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('mausam_live_location_synced', { detail: updated }));
        }

        if (onLocationChanged) {
          onLocationChanged(updated);
        }

        // Return to idle state after showing success feedback
        setTimeout(() => {
          setLocatePhase('idle');
        }, 2500);

        return updated;
      } catch (err: any) {
        console.debug('[useUserLocation] Geolocation info/status:', err);
        const geoError: GeolocationServiceError = err.code
          ? err
          : {
              code: 'UNKNOWN',
              message: err.message || 'Failed to detect location.',
              instruction: 'Please check your device settings or search manually.',
            };
        setLocateError(geoError);
        setLocatePhase('error');
        return null;
      } finally {
        setIsLocating(false);
      }
    },
    [isGeolocationSupported, onLocationChanged, locationSource, accuracyMeters, selectedLocation]
  );

  const clearSavedLocation = useCallback(() => {
    geolocationService.clearSavedLocation();
    locationService.clearSavedLocation();
    const fallback = locationService.getPrimaryLocation();
    setSelectedLocationState(fallback);
    setLocationSource('MANUAL_SEARCH');
    setAccuracyMeters(null);
    setLastDetectedAt(null);
    setNearestStationInfo(null);
    resetError();
    if (onLocationChanged) {
      onLocationChanged(fallback);
    }
  }, [onLocationChanged, resetError]);

  return {
    selectedLocation,
    locationSource,
    isLocating,
    locatePhase,
    locateError,
    accuracyMeters,
    lastDetectedAt,
    nearestStationInfo,
    isGeolocationSupported,
    detectLocation,
    selectLocation,
    clearSavedLocation,
    resetError,
  };
}
