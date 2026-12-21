import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccurateLocationRecord,
  formatAccuracyText,
  isCoarseAccuracy,
  resolveAccurateLocation,
} from '../services/accurateLocationAndPin';

export function useAccurateLiveLocation() {
  const [location, setLocation] = useState<AccurateLocationRecord | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('Ready');
  const [isFetching, setIsFetching] = useState<boolean>(false);

  const reqSeqRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  const commitCoordinates = useCallback(
    async (
      lat: number,
      lon: number,
      accuracyMeters: number | null,
      source: AccurateLocationRecord['source']
    ) => {
      const seq = ++reqSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsFetching(true);
      const isCoarse = isCoarseAccuracy(accuracyMeters);
      setStatusMessage(
        isCoarse
          ? `Approximate (${formatAccuracyText(accuracyMeters)}) — click map or Drop Pin for exact spot`
          : accuracyMeters !== null
          ? `Live GPS locked (±${Math.round(accuracyMeters)}m)`
          : 'Fetching location details...'
      );

      const resolved = await resolveAccurateLocation(
        seq,
        lat,
        lon,
        accuracyMeters,
        source,
        controller.signal
      );

      if (controller.signal.aborted || seq !== reqSeqRef.current) return;
      setLocation(resolved);
      setIsFetching(false);
    },
    []
  );

  const triggerLiveGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatusMessage('Geolocation is not supported here. Click map to set exact pin.');
      return;
    }

    setIsFetching(true);
    setStatusMessage('Requesting high-accuracy live GPS...');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void commitCoordinates(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          'gps'
        );
      },
      (err) => {
        setIsFetching(false);
        setStatusMessage(err.message || 'Live GPS unavailable. Click map to set exact pin.');
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  }, [commitCoordinates]);

  const setManualPin = useCallback(
    (lat: number, lon: number) => {
      void commitCoordinates(lat, lon, 10, 'map-pin');
    },
    [commitCoordinates]
  );

  const searchAndSelectPlace = useCallback(
    async (queryText: string) => {
      const cleaned = queryText.split('·')[0].trim();
      if (!cleaned) return;

      const seq = ++reqSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsFetching(true);
      setStatusMessage(`Searching "${cleaned}"...`);

      try {
        const url =
          `https://nominatim.openstreetmap.org/search?format=jsonv2` +
          `&q=${encodeURIComponent(cleaned)}&limit=1&addressdetails=1`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok || controller.signal.aborted || seq !== reqSeqRef.current) return;

        const list = await res.json();
        if (!Array.isArray(list) || list.length === 0 || seq !== reqSeqRef.current) {
          setStatusMessage(`No match found for "${cleaned}".`);
          setIsFetching(false);
          return;
        }

        const lat = Number(list[0].lat);
        const lon = Number(list[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          await commitCoordinates(lat, lon, null, 'search');
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError' && seq === reqSeqRef.current) {
          setStatusMessage('Search failed. Try again.');
          setIsFetching(false);
        }
      }
    },
    [commitCoordinates]
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return {
    location,
    statusMessage,
    isFetching,
    triggerLiveGps,
    setManualPin,
    searchAndSelectPlace,
  };
}
