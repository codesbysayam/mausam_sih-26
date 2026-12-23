import React from 'react';
import { Globe2, Map as MapIcon } from 'lucide-react';
import type { MapMode } from '../../maps/core/mapTypes';

export interface MapModeOption {
  mode: MapMode;
  label: string;
}

export interface MapModeSwitchProps {
  value: MapMode;
  onChange: (mode: MapMode) => void;
  options?: readonly MapModeOption[];
  ariaLabel?: string;
  className?: string;
}

const DEFAULT_OPTIONS: readonly MapModeOption[] = [
  { mode: 'globe', label: 'Globe' },
  { mode: 'flat', label: 'Flat Map' },
];

/**
 * Compact segmented Globe / Flat Map switch matching the MAUSAM Observatory globe reference.
 */
export const MapModeSwitch: React.FC<MapModeSwitchProps> = ({
  value,
  onChange,
  options = DEFAULT_OPTIONS,
  ariaLabel = 'Map projection mode',
  className = '',
}) => {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`mausam-map-mode-switch ${className}`.trim()}
    >
      {options.map((opt) => {
        const isActive = value === opt.mode;
        const Icon = opt.mode === 'globe' ? Globe2 : MapIcon;
        return (
          <button
            key={opt.mode}
            type="button"
            data-active={isActive ? 'true' : 'false'}
            aria-pressed={isActive}
            onClick={() => onChange(opt.mode)}
            className="mausam-map-mode-btn"
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
