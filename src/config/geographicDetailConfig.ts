// ====================================================================
// MAUSAM — Unified Hyperlocal Geographic Detail Configuration
// Shared zoom-band thresholds, category policies, layer mappings,
// attribution text, and coverage-honesty notices used across every
// MapLibre and Leaflet map surface in MAUSAM.
// ====================================================================

export type GeographicDetailLevel =
  | 'world'
  | 'country'
  | 'state'
  | 'district'
  | 'city'
  | 'neighbourhood'
  | 'street'
  | 'building';

export type GeographicCategoryId =
  | 'places'
  | 'transport'
  | 'healthcare'
  | 'education'
  | 'civic'
  | 'parks'
  | 'waterways'
  | 'businesses'
  | 'stations';

export type GeographicDetailProfile =
  | 'standard'
  | 'radar'
  | 'cyclone'
  | 'warnings'
  | 'agromet'
  | 'light';

export interface GeographicZoomBand {
  readonly level: GeographicDetailLevel;
  readonly label: string;
  readonly minZoom: number;
  readonly maxZoom: number;
  /** Maximum bbox span (degrees) permitted before querying Overpass */
  readonly maxBboxSpanDeg: number;
  /** Whether Overpass supplemental lookups are permitted in this zoom band */
  readonly allowOverpass: boolean;
  /** Overpass element result cap for this band */
  readonly overpassLimit: number;
  /** Coordinate rounding decimals used for normalized cache keys */
  readonly cachePrecision: number;
  /** Short plain-language description of expected geographic detail */
  readonly description: string;
}

export const GEO_DETAIL_MAX_ZOOM = 18;
export const GEO_DETAIL_MOVEEND_DEBOUNCE_MS = 520;
export const GEO_DETAIL_POSITIVE_CACHE_TTL_MS = 20 * 60 * 1000;
export const GEO_DETAIL_EMPTY_CACHE_TTL_MS = 3 * 60 * 1000;

export const MAUSAM_GEO_ATTRIBUTION_TEXT =
  '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors · IMD Station Registry';

export const INCOMPLETE_COVERAGE_NOTICE =
  'Some local places may be missing — OpenStreetMap and basemap coverage vary by area.';

export const GEOGRAPHIC_DETAIL_ZOOM_BANDS: readonly GeographicZoomBand[] = Object.freeze([
  {
    level: 'world',
    label: 'World',
    minZoom: 0,
    maxZoom: 3,
    maxBboxSpanDeg: 360,
    allowOverpass: false,
    overpassLimit: 0,
    cachePrecision: 0,
    description: 'Continents, oceans, countries, major capitals',
  },
  {
    level: 'country',
    label: 'Country',
    minZoom: 3,
    maxZoom: 5,
    maxBboxSpanDeg: 80,
    allowOverpass: false,
    overpassLimit: 0,
    cachePrecision: 0,
    description: 'Countries, capitals, states, major islands & rivers',
  },
  {
    level: 'state',
    label: 'State',
    minZoom: 5,
    maxZoom: 7,
    maxBboxSpanDeg: 25,
    allowOverpass: false,
    overpassLimit: 0,
    cachePrecision: 1,
    description: 'States, districts, major towns, highways & hubs',
  },
  {
    level: 'district',
    label: 'District',
    minZoom: 7,
    maxZoom: 9,
    maxBboxSpanDeg: 8,
    allowOverpass: false,
    overpassLimit: 0,
    cachePrecision: 1,
    description: 'Districts, subdistricts, blocks, towns & rivers',
  },
  {
    level: 'city',
    label: 'City / Town',
    minZoom: 9,
    maxZoom: 11,
    maxBboxSpanDeg: 3,
    allowOverpass: false,
    overpassLimit: 0,
    cachePrecision: 2,
    description: 'Cities, municipalities, neighbourhoods & main roads',
  },
  {
    level: 'neighbourhood',
    label: 'Neighbourhood / Para',
    minZoom: 11,
    maxZoom: 14,
    maxBboxSpanDeg: 1.5,
    allowOverpass: true,
    overpassLimit: 160,
    cachePrecision: 2,
    description: 'Neighbourhoods, paras, villages, local roads & facilities',
  },
  {
    level: 'street',
    label: 'Street / POI',
    minZoom: 14,
    maxZoom: 16,
    maxBboxSpanDeg: 0.25,
    allowOverpass: true,
    overpassLimit: 200,
    cachePrecision: 3,
    description: 'Named streets, intersections & individual POIs',
  },
  {
    level: 'building',
    label: 'Building / Address',
    minZoom: 16,
    maxZoom: 18,
    maxBboxSpanDeg: 0.12,
    allowOverpass: true,
    overpassLimit: 220,
    cachePrecision: 3,
    description: 'Buildings, addresses & house numbers where mapped',
  },
]);

export interface GeographicCategoryMeta {
  readonly id: GeographicCategoryId;
  readonly label: string;
  readonly shortLabel: string;
  readonly color: string;
  readonly minZoom: number;
  /** Corresponding existing layer IDs installed by installGlobalGeographicLabels.ts */
  readonly vectorLayerIds: readonly string[];
}

export const GEOGRAPHIC_CATEGORIES: readonly GeographicCategoryMeta[] = Object.freeze([
  {
    id: 'places',
    label: 'Localities & Paras',
    shortLabel: 'Places',
    color: '#CBD5E1',
    minZoom: 0,
    vectorLayerIds: ['mausam-geo-continent-labels'],
  },
  {
    id: 'transport',
    label: 'Transport & Ports',
    shortLabel: 'Transport',
    color: '#E0BC7A',
    minZoom: 8,
    vectorLayerIds: ['mausam-geo-aerodrome-labels', 'mausam-geo-poi-transit'],
  },
  {
    id: 'healthcare',
    label: 'Healthcare',
    shortLabel: 'Health',
    color: '#E69A8E',
    minZoom: 11.5,
    vectorLayerIds: ['mausam-geo-poi-medical'],
  },
  {
    id: 'education',
    label: 'Education',
    shortLabel: 'Education',
    color: '#A4C0D6',
    minZoom: 12,
    vectorLayerIds: ['mausam-geo-poi-education'],
  },
  {
    id: 'civic',
    label: 'Civic & Landmarks',
    shortLabel: 'Civic',
    color: '#D9D1C0',
    minZoom: 12,
    vectorLayerIds: ['mausam-geo-poi-civic-landmark'],
  },
  {
    id: 'parks',
    label: 'Parks & Peaks',
    shortLabel: 'Parks',
    color: '#94A3B8',
    minZoom: 6,
    vectorLayerIds: ['mausam-geo-park-labels', 'mausam-geo-peak-labels'],
  },
  {
    id: 'waterways',
    label: 'Waterways',
    shortLabel: 'Water',
    color: '#88A6AE',
    minZoom: 7,
    vectorLayerIds: ['mausam-geo-waterway-labels'],
  },
  {
    id: 'businesses',
    label: 'Local Businesses',
    shortLabel: 'Local',
    color: '#BDB6A7',
    minZoom: 14,
    vectorLayerIds: ['mausam-geo-poi-local', 'mausam-geo-housenumbers'],
  },
  {
    id: 'stations',
    label: 'Weather Stations',
    shortLabel: 'Stations',
    color: '#60A5FA',
    minZoom: 5,
    vectorLayerIds: [],
  },
]);

export type GeographicCategoryVisibility = Record<GeographicCategoryId, boolean>;

export const DEFAULT_CATEGORY_VISIBILITY: GeographicCategoryVisibility = {
  places: true,
  transport: true,
  healthcare: true,
  education: true,
  civic: true,
  parks: true,
  waterways: true,
  businesses: false, // Off by default at broad zoom to avoid street clutter
  stations: true,
};

export const PROFILE_CATEGORY_DEFAULTS: Record<
  GeographicDetailProfile,
  GeographicCategoryVisibility
> = {
  standard: { ...DEFAULT_CATEGORY_VISIBILITY },
  radar: {
    places: true,
    transport: false,
    healthcare: false,
    education: false,
    civic: false,
    parks: false,
    waterways: true,
    businesses: false,
    stations: true,
  },
  cyclone: {
    places: true,
    transport: true,
    healthcare: false,
    education: false,
    civic: true,
    parks: false,
    waterways: true,
    businesses: false,
    stations: true,
  },
  warnings: {
    places: true,
    transport: false,
    healthcare: true,
    education: false,
    civic: true,
    parks: false,
    waterways: true,
    businesses: false,
    stations: true,
  },
  agromet: {
    places: true,
    transport: false,
    healthcare: false,
    education: false,
    civic: false,
    parks: true,
    waterways: true,
    businesses: false,
    stations: true,
  },
  light: {
    places: true,
    transport: false,
    healthcare: false,
    education: false,
    civic: false,
    parks: false,
    waterways: true,
    businesses: false,
    stations: true,
  },
};

export const MAUSAM_GEO_DETAIL_SOURCE_ID = 'mausam-geo-detail-src';
export const MAUSAM_GEO_DETAIL_LAYER_IDS = [
  'mausam-geo-detail-roads',
  'mausam-geo-detail-points',
  'mausam-geo-detail-labels',
  'mausam-geo-detail-stations',
  'mausam-geo-detail-station-labels',
] as const;

export function resolveDetailBand(zoom: number): GeographicZoomBand {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, zoom) : 0;
  for (let i = GEOGRAPHIC_DETAIL_ZOOM_BANDS.length - 1; i >= 0; i -= 1) {
    const band = GEOGRAPHIC_DETAIL_ZOOM_BANDS[i];
    if (safeZoom >= band.minZoom) return band;
  }
  return GEOGRAPHIC_DETAIL_ZOOM_BANDS[0];
}

export function getActiveCategoryIds(
  visibility: Partial<GeographicCategoryVisibility> | undefined,
  zoom: number,
  profile: GeographicDetailProfile = 'standard'
): GeographicCategoryId[] {
  const base = PROFILE_CATEGORY_DEFAULTS[profile];
  const merged = visibility ? { ...base, ...visibility } : base;
  return GEOGRAPHIC_CATEGORIES.filter((cat) => merged[cat.id] && zoom >= cat.minZoom).map(
    (cat) => cat.id
  );
}

export function getCategoryColor(category: string): string {
  const match = GEOGRAPHIC_CATEGORIES.find((c) => c.id === category);
  return match?.color ?? '#CBD5E1';
}

export function getCategoryLabel(category: string): string {
  const match = GEOGRAPHIC_CATEGORIES.find((c) => c.id === category);
  return match?.label ?? category;
}
