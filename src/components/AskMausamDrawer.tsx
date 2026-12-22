// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Ask MAUSAM Drawer Container
// Hosts the canonical Tool-Grounded Meteorological Assistant Panel
// ====================================================================

import React, { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CurrentWeather, WeatherStation, LocationRecord } from '../types';
import { WeatherDataBundle } from '../services/weatherService';
import { AskMausamPanel } from './AskMausam/AskMausamPanel';
import { MOTION_DURATION, MOTION_EASE } from '../motion';
import {
  cleanLocationPlaceName,
  type AskMausamTelemetryContext,
} from '../services/askMausamAssistant';

interface AskMausamDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  weather: CurrentWeather;
  weatherBundle?: WeatherDataBundle;
  selectedLocation?: LocationRecord;
  currentStation: WeatherStation;
  onSelectLocation?: (location: LocationRecord) => void;
  onNavigateTab?: (tabId: string) => void;
}

export const AskMausamDrawer: React.FC<AskMausamDrawerProps> = ({
  isOpen,
  onClose,
  weather,
  weatherBundle,
  selectedLocation,
  currentStation,
  onSelectLocation,
}) => {
  const { locationName, regionLabel } = useMemo(
    () =>
      cleanLocationPlaceName({
        locality: selectedLocation?.locality,
        city: selectedLocation?.city || currentStation?.district,
        district: selectedLocation?.district,
        name: selectedLocation?.displayName || selectedLocation?.name || currentStation?.name,
        state: selectedLocation?.state || currentStation?.state,
        country: selectedLocation?.country || 'India',
      }),
    [
      selectedLocation?.locality,
      selectedLocation?.city,
      selectedLocation?.district,
      selectedLocation?.displayName,
      selectedLocation?.name,
      selectedLocation?.state,
      selectedLocation?.country,
      currentStation?.district,
      currentStation?.name,
      currentStation?.state,
    ]
  );

  const locLat =
    typeof selectedLocation?.lat === 'number' && Number.isFinite(selectedLocation.lat)
      ? selectedLocation.lat
      : currentStation?.lat ?? 20.2961;
  const locLng =
    typeof selectedLocation?.lng === 'number' && Number.isFinite(selectedLocation.lng)
      ? selectedLocation.lng
      : currentStation?.lng ?? 85.8245;

  const memoizedLocation = useMemo(
    () => ({
      name: regionLabel ? `${locationName}, ${regionLabel}` : locationName,
      city: locationName,
      state: selectedLocation?.state || currentStation?.state || '',
      district: selectedLocation?.district || locationName,
      lat: locLat,
      lng: locLng,
    }),
    [
      locationName,
      regionLabel,
      selectedLocation?.state,
      selectedLocation?.district,
      currentStation?.state,
      locLat,
      locLng,
    ]
  );

  const telemetryContext: AskMausamTelemetryContext = useMemo(() => {
    const cur = weatherBundle?.current ?? weather;
    const alerts = Array.isArray(weatherBundle?.alerts) ? weatherBundle!.alerts : [];
    const rawAqi =
      typeof cur?.aqi === 'number' && Number.isFinite(cur.aqi)
        ? cur.aqi
        : typeof weather?.aqi === 'number' && Number.isFinite(weather.aqi)
        ? weather.aqi
        : null;
    const tempVal =
      typeof cur?.temp === 'number' && Number.isFinite(cur.temp) ? cur.temp : null;
    const humVal =
      typeof cur?.humidity === 'number' && Number.isFinite(cur.humidity) ? cur.humidity : null;
    const windVal =
      typeof cur?.windSpeed === 'number' && Number.isFinite(cur.windSpeed) ? cur.windSpeed : null;
    const sky =
      typeof cur?.condition === 'string' && cur.condition.trim().length > 0
        ? cur.condition.trim()
        : 'Monitoring';
    const warningSummary =
      alerts.length > 0
        ? alerts[0].title || `${alerts.length} Active Alert`
        : 'None';

    return {
      locationName,
      regionLabel,
      lat: locLat,
      lon: locLng,
      tempC: tempVal,
      skyCondition: sky,
      humidityPct: humVal,
      windKmh: windVal,
      aqi: rawAqi,
      warningSummary,
      alertCount: alerts.length,
      dataSource: cur?.dataSource || 'Open-Meteo Model Grid',
      language: 'EN',
    };
  }, [weatherBundle, weather, locationName, regionLabel, locLat, locLng]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id="ask-mausam-drawer"
          className="fixed inset-0 z-[80] overflow-hidden flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ask-mausam-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: MOTION_DURATION.FAST, ease: MOTION_EASE.FEEDBACK }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            aria-hidden="true"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: MOTION_DURATION.STANDARD, ease: MOTION_EASE.CINEMATIC }}
            className="relative w-full max-w-2xl bg-[var(--m-surface-inset)] h-full shadow-2xl flex flex-col z-10 border-l border-[var(--m-border)]"
          >
            <AskMausamPanel
              currentLocation={memoizedLocation}
              telemetryContext={telemetryContext}
              onClose={onClose}
              onSelectLocation={(locStr) => {
                if (onSelectLocation) {
                  onSelectLocation({
                    id: `loc-${Date.now()}`,
                    name: locStr,
                    displayName: locStr,
                    city: locStr,
                    state: selectedLocation?.state || currentStation?.state || '',
                    district: locStr,
                    lat: locLat,
                    lng: locLng,
                    timezone: selectedLocation?.timezone || 'auto',
                    weatherStation: `${locStr} Observatory`,
                  });
                }
              }}
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
