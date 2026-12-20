// ====================================================================
// MAUSAM — Exact Geolocation Hook (Zero Hardcoded City Fallback)
// Resolves device coordinates directly via OpenStreetMap Nominatim
// zoom=18 without forcing broad metro names like "Kolkata".
// ====================================================================

import { useCallback, useEffect, useState } from 'react';
import { ResolvedLocation, reverseGeocodeExact } from '../services/locationAndPoi';

export function useExactLocation() {
  const [location, setLocation] = useState<ResolvedLocation | null>(null);
  const [locating, setLocating] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const requestCurrentLocation = useCallback(() => {
    setLocating(true);
    setError(null);

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocating(false);
      setError('Geolocation is not supported in this browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        try {
          const resolved = await reverseGeocodeExact(lat, lon);
          setLocation(resolved);
        } catch {
          const label = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
          setLocation({
            name: label,
            suburbOrLocality: label,
            district: '',
            state: '',
            country: '',
            lat,
            lon,
            displayLabel: label,
          });
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setError(err.message || 'Location permission denied.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, []);

  useEffect(() => {
    requestCurrentLocation();
  }, [requestCurrentLocation]);

  return {
    location,
    setLocation,
    locating,
    error,
    requestCurrentLocation,
  };
}
