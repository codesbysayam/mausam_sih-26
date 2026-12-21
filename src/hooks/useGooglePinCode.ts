import { useEffect, useRef, useState } from 'react';
import {
  fetchGooglePinLocation,
  type GooglePinLocation,
} from '../services/googlePincodeResolver';

export function useGooglePinCode(lat: number | null, lon: number | null) {
  const [googleLoc, setGoogleLoc] = useState<GooglePinLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const reqIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setGoogleLoc(null);
      setLoading(false);
      return;
    }

    const myReqId = ++reqIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setGoogleLoc(null);

    fetchGooglePinLocation(lat, lon, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || myReqId !== reqIdRef.current) return;
        setGoogleLoc(result);
      })
      .catch(() => {
        // Ignore abort / network errors without showing wrong fallback PIN
      })
      .finally(() => {
        if (myReqId === reqIdRef.current) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [lat, lon]);

  return {
    googleLoc,
    pinCode: googleLoc?.postalCode ?? null,
    loading,
  };
}
