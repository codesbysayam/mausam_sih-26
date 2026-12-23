import { useState, useCallback, useRef } from 'react';
import { LocationRecord } from '../types';
import { locationService } from '../services/locationService';
import {
  geolocationService,
  ResolvedUserLocation,
  GeolocationServiceError,
  NearestStationResult,
} from '../services/geolocationService';

export type LocatingPhase =
  | 'idle'
  | 'prompting'
  | 'locating'
  | 'refining'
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
  const selectionGenerationRef = useRef(0);

  const resetError = useCallback(() => {
    setLocateError(null);
    setLocatePhase('idle');
  }, []);

  const selectLocation = useCallback(
    (loc: LocationRecord, source: 'DEVICE_GPS' | 'MANUAL_SEARCH' = 'MANUAL_SEARCH') => {
      selectionGenerationRef.current += 1;
      geolocationService.cancelActiveRequest();
      const updated = locationService.setSelectedLocation(loc, source);
      setSelectedLocationState(updated);
      setLocationSource(source);
      setIsLocating(false);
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

      const requestId = ++selectionGenerationRef.current;
      setIsLocating(true);
      setLocatePhase('locating');
      setLocateError(null);

      try {
        setLocatePhase('locating');
        const resolved: ResolvedUserLocation = await geolocationService.detectUserLocation({
          forceRefresh,
          refine: true,
          onCoordinatesAcquired: (coords, phase) => {
            if (requestId !== selectionGenerationRef.current) return;
            setLocatePhase(phase);
            setAccuracyMeters(coords.accuracy);
            setLastDetectedAt(new Date(coords.timestamp || Date.now()));
          },
        });

        // Ignore stale GPS result if user manually selected a location or triggered a newer refresh
        if (requestId !== selectionGenerationRef.current) {
          return null;
        }

        const fixAccuracy = resolved.rawCoordinates.accuracy;
        const isIpFallback = resolved.source === 'IP_FALLBACK';

        // Accept valid coordinate fixes regardless of accuracy (>500m is kept and disclosed).
        // A subsequent explicit refresh can improve the fix.
        setLocatePhase('geocoding');
        setAccuracyMeters(isIpFallback ? null : fixAccuracy);
        setLastDetectedAt(resolved.detectedAt);
        setNearestStationInfo(resolved.nearestStation);
        const resolvedSource = isIpFallback ? 'MANUAL_SEARCH' : 'DEVICE_GPS';
        setLocationSource(resolvedSource);

        const updated = locationService.setSelectedLocation(resolved.record, resolvedSource);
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
          if (requestId === selectionGenerationRef.current) {
            setLocatePhase('idle');
          }
        }, 2500);

        return updated;
      } catch (err: any) {
        if (requestId !== selectionGenerationRef.current) {
          return null;
        }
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
        if (requestId === selectionGenerationRef.current) {
          setIsLocating(false);
        }
      }
    },
    [isGeolocationSupported, onLocationChanged]
  );

  const clearSavedLocation = useCallback(() => {
    selectionGenerationRef.current += 1;
    geolocationService.cancelActiveRequest();
    geolocationService.clearSavedLocation();
    locationService.clearSavedLocation();
    const fallback = locationService.getPrimaryLocation();
    setSelectedLocationState(fallback);
    setLocationSource('MANUAL_SEARCH');
    setAccuracyMeters(null);
    setLastDetectedAt(null);
    setNearestStationInfo(null);
    setIsLocating(false);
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
