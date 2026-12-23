/**
 * MAUSAM Unified 3D Map System — Core Type Definitions
 */

export type MapRendererKind = 'maplibre' | 'leaflet' | 'svg' | 'threejs';

export type MapMode = 'globe' | 'flat' | 'regional' | 'mini' | 'index' | 'scene';

export type MapDataStatus =
  | 'live'
  | 'modelled'
  | 'forecast'
  | 'delayed'
  | 'stale'
  | 'unavailable'
  | 'error';

export type MapControlId =
  | 'search'
  | 'mode-switch'
  | 'basemap-switcher'
  | 'layers-rail'
  | 'playback'
  | 'opacity'
  | 'zoom'
  | 'locate'
  | 'legend'
  | 'metric-selector'
  | 'state-selector'
  | 'camera-reset';

export interface MapConfig {
  /** Stable identifier for the map instance/view */
  mapId: string;
  /** Human-readable title */
  title: string;
  /** Concise operational purpose of this distinct map */
  purpose: string;
  /** Underlying rendering engine */
  renderer: MapRendererKind;
  /** Modes supported by this map */
  supportedModes: readonly MapMode[];
  /** Default mode on initial mount */
  initialMode: MapMode;
  /** Layers or overlay families authorized for this map */
  allowedLayers: readonly string[];
  /** Interactive controls exposed in this map's chrome */
  availableControls: readonly MapControlId[];
  /** Primary verified data source description */
  dataSource: string;
  /** Honest attribution string rendered or exposed to screen readers */
  attribution: string;
  /** Accessible region label for assistive technology */
  accessibilityLabel: string;
  /** Relative source path of the implementation module */
  componentPath: string;
  /** Default data provenance status before live fetch resolves */
  defaultStatus: MapDataStatus;
}
