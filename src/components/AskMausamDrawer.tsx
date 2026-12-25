// ====================================================================
// MAUSAM - Atmospheric Intelligence Platform
// Ask MAUSAM Drawer Container
// Hosts the canonical Tool-Grounded Meteorological Assistant Panel
// ====================================================================

import React, { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useModalA11y } from '../hooks/useModalA11y';
import { CurrentWeather, WeatherStation, LocationRecord } from '../types';
import { WeatherDataBundle } from '../services/weatherService';
import { AskMausamPanel, type SwitchLocationTarget } from './AskMausam/AskMausamPanel';
import { MOTION_DURATION, MOTION_EASE } from '../motion';
import {
  buildTelemetryContextFromBundle,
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
  const telemetryContext: AskMausamTelemetryContext = useMemo(
    () =>
      buildTelemetryContextFromBundle({
        selectedLocation,
        currentStation,
        weatherBundle,
        weather,
        language: 'EN',
      }),
    [selectedLocation, currentStation, weatherBundle, weather]
  );

  const memoizedLocation = useMemo(
    () => ({
      name: telemetryContext.regionLabel
        ? `${telemetryContext.locationName}, ${telemetryContext.regionLabel}`
        : telemetryContext.locationName,
      city: telemetryContext.locationName,
      state: selectedLocation?.state || currentStation?.state || '',
      country: telemetryContext.country || selectedLocation?.country || '',
      district: selectedLocation?.district || telemetryContext.locationName,
      lat: telemetryContext.lat,
      lng: telemetryContext.lon,
    }),
    [
      telemetryContext.locationName,
      telemetryContext.regionLabel,
      telemetryContext.country,
      telemetryContext.lat,
      telemetryContext.lon,
      selectedLocation?.state,
      selectedLocation?.country,
      selectedLocation?.district,
      currentStation?.state,
    ]
  );

  const handleSwitchLocation = (target: SwitchLocationTarget) => {
    if (!onSelectLocation) return;
    const locName = typeof target === 'string' ? target : target.name;
    const nextLat =
      typeof target === 'object' && typeof target.lat === 'number' && Number.isFinite(target.lat)
        ? target.lat
        : telemetryContext.lat;
    const nextLng =
      typeof target === 'object' && typeof target.lng === 'number' && Number.isFinite(target.lng)
        ? target.lng
        : telemetryContext.lon;
    const nextState =
      typeof target === 'object' && target.state
        ? target.state
        : selectedLocation?.state || currentStation?.state || '';
    const nextCountry =
      typeof target === 'object' && target.country
        ? target.country
        : telemetryContext.country || selectedLocation?.country || '';

    onSelectLocation({
      id: `loc-${nextLat.toFixed(4)}-${nextLng.toFixed(4)}`,
      name: locName,
      displayName: locName,
      city: locName,
      state: nextState,
      country: nextCountry || undefined,
      district: (typeof target === 'object' && target.district) || locName,
      lat: nextLat,
      lng: nextLng,
      timezone: selectedLocation?.timezone || 'auto',
      weatherStation: `${locName} Observatory`,
    });
  };

  const drawerRef = useRef<HTMLDivElement>(null);

  useModalA11y({
    isOpen,
    onClose,
    containerRef: drawerRef,
    lockScroll: true,
  });

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          id="ask-mausam-drawer"
          style={{ zIndex: 'var(--z-dialog)' }}
          className="fixed inset-0 overflow-hidden flex justify-end"
          role="presentation"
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
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ask-mausam-title"
            tabIndex={-1}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: MOTION_DURATION.STANDARD, ease: MOTION_EASE.CINEMATIC }}
            className="relative w-full max-w-2xl bg-[var(--mausam-surface-2)] h-[100dvh] shadow-[var(--mausam-shadow-dialog)] flex flex-col z-10 border-l border-[var(--mausam-border)]"
          >
            <AskMausamPanel
              currentLocation={memoizedLocation}
              telemetryContext={telemetryContext}
              weatherBundle={weatherBundle}
              onClose={onClose}
              onSelectLocation={handleSwitchLocation}
            />
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
