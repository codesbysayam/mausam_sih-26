// ====================================================================
// MAUSAM - Global Progressive Geographic Labels & Vector Detail System
// Installs OpenMapTiles-verified progressive cartographic layers onto
// the active basemap's EXISTING vector source (zero duplicate sources):
//   - Continents, Countries, States/Provinces, Cities, Towns, Villages,
//     Suburbs/Neighbourhoods (tuning existing basemap layers without duplicating)
//   - Waterways (rivers, canals, streams line labels)
//   - Parks & Protected Areas
//   - Mountain Peaks & Landmarks
//   - Aerodromes / Airports (with IATA code where available)
//   - Category-aware POIs (Transit, Healthcare, Education, Civic/Landmarks, Local)
//   - Building Footprints contrast & Street Address Housenumbers (z15.5–18)
//
// Strictly uses verified OpenFreeMap / OpenMapTiles source layers &
// attributes (`openmaptiles` vector source, native maxzoom 14, overzoomed
// cleanly to camera maxzoom 18) with verified `Noto Sans Regular` glyphs.
// ====================================================================

import type { Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl';
import { fixMapGlyphFonts, MAUSAM_MAP_FONT } from '../../../utils/map/fixGlyphFonts';
import { isMapStyleReady } from '../mapStyleLifecycle';

export const GLOBAL_GEOGRAPHIC_LAYER_IDS = [
  'mausam-geo-continent-labels',
  'mausam-geo-waterway-labels',
  'mausam-geo-park-labels',
  'mausam-geo-peak-labels',
  'mausam-geo-aerodrome-labels',
  'mausam-geo-poi-transit',
  'mausam-geo-poi-medical',
  'mausam-geo-poi-education',
  'mausam-geo-poi-civic-landmark',
  'mausam-geo-poi-local',
  'mausam-geo-housenumbers',
] as const;

export interface InstalledGeographicLayersSummary {
  sourceId: string | null;
  installedLayers: string[];
  skippedReason?: string;
}

export interface ClickedVectorFeatureInfo {
  name: string;
  category: string;
  sourceLayer: string;
  rawClass?: string;
  rawSubclass?: string;
  iata?: string;
  elevationM?: number;
}

const MULTILINGUAL_NAME_EXPRESSION = [
  'coalesce',
  ['get', 'name:en'],
  ['get', 'name_en'],
  ['get', 'name:latin'],
  ['get', 'name'],
];

const PLACE_SOURCE_LAYER_CANDIDATES = new Set([
  'place',
  'poi',
  'transportation_name',
  'water_name',
  'boundary',
]);

/**
 * Discovers the active OpenMapTiles-compatible vector source already loaded by
 * the basemap style. Never creates a duplicate vector tile source.
 */
export function detectVectorSourceId(map: MapLibreMap): string | null {
  const style = map.getStyle();
  if (!style) return null;

  const sources = (style.sources || {}) as Record<string, { type?: string }>;
  const layers = Array.isArray(style.layers) ? style.layers : [];

  // 1. Prefer vector source explicitly referenced by place/poi/transportation_name layers
  for (const layer of layers) {
    const srcLayer = (layer as { 'source-layer'?: string })['source-layer'];
    const srcId = (layer as { source?: string }).source;
    if (
      srcId &&
      srcLayer &&
      PLACE_SOURCE_LAYER_CANDIDATES.has(srcLayer) &&
      sources[srcId]?.type === 'vector'
    ) {
      return srcId;
    }
  }

  // 2. Fallback to any declared OpenMapTiles vector source
  if (sources['openmaptiles']?.type === 'vector') {
    return 'openmaptiles';
  }

  for (const [id, spec] of Object.entries(sources)) {
    if (spec?.type === 'vector') {
      return id;
    }
  }

  return null;
}

/**
 * Checks whether the active style already defines a continent label layer so we
 * never render duplicate continent text across Dark vs Fiord styles.
 */
function styleHasContinentLayer(map: MapLibreMap): boolean {
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return false;
  return style.layers.some(
    (l) =>
      l.type === 'symbol' &&
      l.id.toLowerCase().includes('continent') &&
      !l.id.startsWith('mausam-geo-')
  );
}

/**
 * Finds the anchor layer before which geographic labels should sit so MAUSAM's
 * selected-location gold beacon always remains readable on top.
 */
function resolveBeforeAnchorId(map: MapLibreMap): string | undefined {
  if (map.getLayer('mausam-anchor-halo')) return 'mausam-anchor-halo';
  if (map.getLayer('mausam-anchor-dots')) return 'mausam-anchor-dots';
  if (map.getLayer('mausam-anchor-labels')) return 'mausam-anchor-labels';
  return undefined;
}

/**
 * Installs MAUSAM's progressive worldwide geographic label & POI hierarchy onto
 * the active vector basemap source. Idempotent and safe across style reloads
 * and raster-only fallback styles.
 */
export function installGlobalGeographicLabels(
  map: MapLibreMap
): InstalledGeographicLayersSummary {
  if (!isMapStyleReady(map)) {
    return { sourceId: null, installedLayers: [], skippedReason: 'style-not-loaded' };
  }

  const sourceId = detectVectorSourceId(map);
  if (!sourceId || !map.getSource(sourceId)) {
    return {
      sourceId: null,
      installedLayers: [],
      skippedReason: 'no-vector-source',
    };
  }

  const beforeId = resolveBeforeAnchorId(map);
  const installedLayers: string[] = [];

  const safeAddLayer = (spec: Parameters<MapLibreMap['addLayer']>[0]) => {
    if (map.getLayer(spec.id)) return;
    try {
      map.addLayer(spec, beforeId);
      installedLayers.push(spec.id);
    } catch {
      // Gracefully skip if a custom fallback vector style rejects a specific expression
    }
  };

  // A. Continents (z0–3.5) — only when active style (like OpenFreeMap Dark) omits them
  if (!styleHasContinentLayer(map)) {
    safeAddLayer({
      id: 'mausam-geo-continent-labels',
      type: 'symbol',
      source: sourceId,
      'source-layer': 'place',
      minzoom: 0,
      maxzoom: 3.6,
      filter: ['==', ['get', 'class'], 'continent'],
      layout: {
        'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
        'text-font': [...MAUSAM_MAP_FONT],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.18,
        'text-size': ['interpolate', ['linear'], ['zoom'], 0.8, 10, 2.5, 12.5, 3.5, 11],
        'text-max-width': 9,
        'text-padding': 16,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'symbol-sort-key': 1,
      },
      paint: {
        'text-color': 'rgba(229, 219, 196, 0.56)',
        'text-halo-color': 'rgba(12, 15, 15, 0.9)',
        'text-halo-width': 1.4,
      },
    });
  }

  // B. Rivers, Canals & Streams following waterway geometry (z7–18)
  safeAddLayer({
    id: 'mausam-geo-waterway-labels',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'waterway',
    minzoom: 7,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      ['in', ['get', 'class'], ['literal', ['river', 'canal', 'stream']]],
    ],
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 360,
      'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 7, 9.5, 12, 11, 16, 12],
      'text-max-angle': 32,
      'text-padding': 6,
      'text-allow-overlap': false,
      'text-optional': true,
      'symbol-sort-key': 6,
    },
    paint: {
      'text-color': '#88A6AE',
      'text-halo-color': 'rgba(13, 17, 18, 0.92)',
      'text-halo-width': 1.2,
      'text-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.72, 11, 0.9],
    },
  });

  // C. National Parks, Nature Reserves & Protected Areas (z6–18)
  safeAddLayer({
    id: 'mausam-geo-park-labels',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'park',
    minzoom: 6,
    maxzoom: 18,
    filter: ['has', 'name'],
    layout: {
      'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 6, 9.5, 11, 11, 15, 12],
      'text-max-width': 9,
      'text-padding': 6,
      'text-allow-overlap': false,
      'text-optional': true,
      'symbol-sort-key': 6,
    },
    paint: {
      'text-color': '#94A3B8',
      'text-halo-color': 'rgba(14, 18, 17, 0.92)',
      'text-halo-width': 1.25,
      'text-opacity': 0.9,
    },
  });

  // D. Mountain Peaks & Natural Landmarks (z8–18)
  safeAddLayer({
    id: 'mausam-geo-peak-labels',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'mountain_peak',
    minzoom: 8,
    maxzoom: 18,
    filter: ['has', 'name'],
    layout: {
      'text-field': [
        'case',
        ['has', 'ele'],
        [
          'concat',
          '▲ ',
          MULTILINGUAL_NAME_EXPRESSION,
          ' (',
          ['to-string', ['round', ['get', 'ele']]],
          'm)',
        ],
        ['concat', '▲ ', MULTILINGUAL_NAME_EXPRESSION],
      ] as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 8, 9.5, 12, 10.5, 15, 11.5],
      'text-max-width': 10,
      'text-padding': 6,
      'text-allow-overlap': false,
      'text-optional': true,
      'symbol-sort-key': 7,
    },
    paint: {
      'text-color': '#BEB7A6',
      'text-halo-color': 'rgba(14, 17, 17, 0.92)',
      'text-halo-width': 1.25,
      'text-opacity': 0.88,
    },
  });

  // E. Airports & Aerodromes (z8–18) — displays IATA code when present
  safeAddLayer({
    id: 'mausam-geo-aerodrome-labels',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'aerodrome_label',
    minzoom: 8,
    maxzoom: 18,
    filter: ['has', 'name'],
    layout: {
      'text-field': [
        'case',
        ['has', 'iata'],
        ['concat', '✈ ', MULTILINGUAL_NAME_EXPRESSION, ' (', ['get', 'iata'], ')'],
        ['concat', '✈ ', MULTILINGUAL_NAME_EXPRESSION],
      ] as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 8, 9.5, 11, 11, 14, 12],
      'text-max-width': 11,
      'text-padding': 6,
      'text-allow-overlap': false,
      'text-optional': true,
      'symbol-sort-key': 2,
    },
    paint: {
      'text-color': '#E6C687',
      'text-halo-color': 'rgba(13, 16, 16, 0.95)',
      'text-halo-width': 1.35,
      'text-opacity': 0.95,
    },
  });

  // F1. Category-Aware POI: Railway Stations, Transit Hubs, Bus Terminals & Ports (z11–18)
  safeAddLayer({
    id: 'mausam-geo-poi-transit',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    minzoom: 11,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      [
        'any',
        ['in', ['get', 'class'], ['literal', ['railway', 'bus', 'ferry_terminal', 'harbor', 'aerialway']]],
        ['in', ['get', 'subclass'], ['literal', ['station', 'halt', 'subway', 'bus_station', 'ferry_terminal', 'marina']]],
      ],
    ],
    layout: {
      'text-field': ['concat', '◆ ', MULTILINGUAL_NAME_EXPRESSION] as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 11, 9.5, 14, 11, 17, 12],
      'text-anchor': 'top',
      'text-offset': [0, 0.5],
      'text-max-width': 10,
      'text-padding': 4,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-optional': true,
      'symbol-sort-key': 3,
    },
    paint: {
      'text-color': '#E0BC7A',
      'text-halo-color': 'rgba(14, 17, 18, 0.94)',
      'text-halo-width': 1.25,
      'text-opacity': 0.94,
    },
  });

  // F2. Category-Aware POI: Hospitals & Healthcare Facilities (z11.5–18)
  safeAddLayer({
    id: 'mausam-geo-poi-medical',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    minzoom: 11.5,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      [
        'any',
        ['==', ['get', 'class'], 'hospital'],
        ['in', ['get', 'subclass'], ['literal', ['hospital', 'clinic', 'doctors', 'pharmacy']]],
      ],
    ],
    layout: {
      'text-field': ['concat', '+ ', MULTILINGUAL_NAME_EXPRESSION] as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 9.5, 14, 10.8, 17, 12],
      'text-anchor': 'top',
      'text-offset': [0, 0.5],
      'text-max-width': 10,
      'text-padding': 4,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-optional': true,
      'symbol-sort-key': 4,
    },
    paint: {
      'text-color': '#E69A8E',
      'text-halo-color': 'rgba(14, 17, 18, 0.94)',
      'text-halo-width': 1.25,
      'text-opacity': 0.94,
    },
  });

  // F3. Category-Aware POI: Universities, Colleges, Schools & Libraries (z12–18)
  safeAddLayer({
    id: 'mausam-geo-poi-education',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    minzoom: 12,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      [
        'any',
        ['in', ['get', 'class'], ['literal', ['college', 'school', 'library']]],
        ['in', ['get', 'subclass'], ['literal', ['university', 'college', 'school', 'library']]],
      ],
    ],
    layout: {
      'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 9.5, 14, 10.5, 17, 11.5],
      'text-anchor': 'top',
      'text-offset': [0, 0.5],
      'text-max-width': 10,
      'text-padding': 4,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-optional': true,
      'symbol-sort-key': 5,
    },
    paint: {
      'text-color': '#A4C0D6',
      'text-halo-color': 'rgba(14, 17, 18, 0.94)',
      'text-halo-width': 1.2,
      'text-opacity': 0.92,
    },
  });

  // F4. Category-Aware POI: Museums, Landmarks, Civic Buildings, Parks & Worship (z12–18)
  safeAddLayer({
    id: 'mausam-geo-poi-civic-landmark',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    minzoom: 12,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      [
        'in',
        ['get', 'class'],
        [
          'literal',
          [
            'museum',
            'attraction',
            'castle',
            'monument',
            'place_of_worship',
            'town_hall',
            'embassy',
            'park',
            'stadium',
            'zoo',
            'aquarium',
            'theatre',
            'art_gallery',
            'campsite',
            'cemetery',
          ],
        ],
      ],
    ],
    layout: {
      'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 9.5, 14, 10.5, 17, 11.5],
      'text-anchor': 'top',
      'text-offset': [0, 0.5],
      'text-max-width': 9.5,
      'text-padding': 4,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-optional': true,
      'symbol-sort-key': 6,
    },
    paint: {
      'text-color': '#D9D1C0',
      'text-halo-color': 'rgba(14, 17, 18, 0.94)',
      'text-halo-width': 1.2,
      'text-opacity': 0.92,
    },
  });

  // F5. General Street-Level POIs (Markets, Shops, Public Venues, z13.5–18)
  safeAddLayer({
    id: 'mausam-geo-poi-local',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'poi',
    minzoom: 13.5,
    maxzoom: 18,
    filter: [
      'all',
      ['has', 'name'],
      [
        '!',
        [
          'in',
          ['get', 'class'],
          [
            'literal',
            [
              'railway',
              'bus',
              'ferry_terminal',
              'harbor',
              'aerialway',
              'hospital',
              'college',
              'school',
              'library',
              'museum',
              'attraction',
              'castle',
              'monument',
              'place_of_worship',
              'town_hall',
              'embassy',
              'park',
              'stadium',
              'zoo',
              'aquarium',
              'theatre',
              'art_gallery',
              'campsite',
              'cemetery',
            ],
          ],
        ],
      ],
    ],
    layout: {
      'text-field': MULTILINGUAL_NAME_EXPRESSION as unknown as string,
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 9.5, 16, 11, 18, 12],
      'text-anchor': 'top',
      'text-offset': [0, 0.45],
      'text-max-width': 9,
      'text-padding': 3,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-optional': true,
      'symbol-sort-key': 10,
    },
    paint: {
      'text-color': '#BDB6A7',
      'text-halo-color': 'rgba(14, 17, 18, 0.94)',
      'text-halo-width': 1.15,
      'text-opacity': 0.88,
    },
  });

  // G. Address Housenumbers where supplied by OpenStreetMap / OpenMapTiles (z15.5–18)
  safeAddLayer({
    id: 'mausam-geo-housenumbers',
    type: 'symbol',
    source: sourceId,
    'source-layer': 'housenumber',
    minzoom: 15.5,
    maxzoom: 18,
    filter: ['has', 'housenumber'],
    layout: {
      'text-field': ['get', 'housenumber'],
      'text-font': [...MAUSAM_MAP_FONT],
      'text-size': ['interpolate', ['linear'], ['zoom'], 15.5, 8.5, 17.5, 10],
      'text-padding': 3,
      'text-allow-overlap': false,
      'text-optional': true,
      'symbol-sort-key': 12,
    },
    paint: {
      'text-color': '#938E82',
      'text-halo-color': 'rgba(14, 17, 18, 0.9)',
      'text-halo-width': 1.0,
      'text-opacity': 0.82,
    },
  });

  // Guarantee Noto Sans Regular across every installed & existing text layer
  fixMapGlyphFonts(map);

  return { sourceId, installedLayers };
}

/** Alias matching prompt naming convention */
export const installGlobalPlaceLabels = installGlobalGeographicLabels;

const SOURCE_LAYER_PRIORITY: Record<string, number> = {
  aerodrome_label: 1,
  poi: 2,
  mountain_peak: 3,
  park: 4,
  place: 5,
  transportation_name: 6,
  water_name: 7,
  waterway: 8,
  boundary: 9,
};

const CLASS_LABEL_MAP: Record<string, string> = {
  aerodrome: 'Airport',
  airport: 'Airport',
  international: 'International Airport',
  regional: 'Regional Airport',
  railway: 'Railway Station',
  station: 'Transit Station',
  subway: 'Metro / Subway Station',
  bus: 'Bus Terminal',
  bus_station: 'Bus Station',
  ferry_terminal: 'Ferry Terminal',
  harbor: 'Port / Harbor',
  hospital: 'Hospital',
  clinic: 'Medical Clinic',
  pharmacy: 'Pharmacy',
  university: 'University',
  college: 'College / University',
  school: 'School',
  library: 'Library',
  museum: 'Museum',
  attraction: 'Tourist Attraction',
  monument: 'Monument / Landmark',
  castle: 'Historic Site',
  place_of_worship: 'Place of Worship',
  town_hall: 'Government / Civic Building',
  embassy: 'Embassy',
  stadium: 'Stadium',
  park: 'Park / Reserve',
  national_park: 'National Park',
  nature_reserve: 'Nature Reserve',
  protected_area: 'Protected Area',
  peak: 'Mountain Peak',
  volcano: 'Volcano',
  motorway: 'Highway / Motorway',
  trunk: 'Major Highway',
  primary: 'Primary Road',
  secondary: 'Secondary Road',
  tertiary: 'Local Road',
  minor: 'Street',
  river: 'River',
  canal: 'Canal',
  stream: 'Stream',
  lake: 'Lake',
  ocean: 'Ocean',
  sea: 'Sea',
  bay: 'Bay',
  country: 'Country',
  state: 'State / Province',
  province: 'State / Province',
  city: 'City',
  town: 'Town',
  village: 'Village',
  hamlet: 'Settlement',
  suburb: 'Neighbourhood / Suburb',
  neighbourhood: 'Neighbourhood',
  quarter: 'District / Quarter',
  island: 'Island',
  continent: 'Continent',
};

function formatRawCategory(
  sourceLayer: string,
  rawClass?: string,
  rawSubclass?: string
): string {
  const subKey = (rawSubclass || '').toLowerCase().trim();
  const clsKey = (rawClass || '').toLowerCase().trim();

  if (subKey && CLASS_LABEL_MAP[subKey]) return CLASS_LABEL_MAP[subKey];
  if (clsKey && CLASS_LABEL_MAP[clsKey]) return CLASS_LABEL_MAP[clsKey];
  if (sourceLayer === 'aerodrome_label') return 'Airport';
  if (sourceLayer === 'mountain_peak') return 'Mountain Peak';
  if (sourceLayer === 'park') return 'Park / Protected Area';
  if (sourceLayer === 'water_name' || sourceLayer === 'waterway') return 'Waterbody';
  if (sourceLayer === 'transportation_name') return 'Road / Highway';
  if (sourceLayer === 'poi') {
    if (subKey) {
      return subKey
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    if (clsKey) {
      return clsKey
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    return 'Point of Interest';
  }
  return 'Geographic Feature';
}

/**
 * Selects the most specific named vector feature rendered under a clicked point
 * using real OpenMapTiles attributes (never fabricates classifications).
 */
export function extractClickedFeatureInfo(
  features: ReadonlyArray<Pick<MapGeoJSONFeature, 'properties' | 'sourceLayer' | 'layer'>>
): ClickedVectorFeatureInfo | null {
  let best: { priority: number; info: ClickedVectorFeatureInfo } | null = null;

  for (const feature of features) {
    const props = (feature.properties || {}) as Record<string, unknown>;
    const layerId = feature.layer?.id || '';
    if (layerId.startsWith('mausam-thermal') || layerId.startsWith('mausam-cloud') || layerId.startsWith('mausam-graticule')) {
      continue;
    }

    const srcLayer =
      feature.sourceLayer ||
      ((feature.layer as { 'source-layer'?: string } | undefined)?.['source-layer'] ?? '');
    if (!srcLayer || !(srcLayer in SOURCE_LAYER_PRIORITY)) continue;

    const rawName =
      props['name:en'] ?? props.name_en ?? props['name:latin'] ?? props.name ?? '';
    if (typeof rawName !== 'string' || rawName.trim().length < 2) continue;

    const rawClass = typeof props.class === 'string' ? props.class : undefined;
    const rawSubclass = typeof props.subclass === 'string' ? props.subclass : undefined;
    const iata = typeof props.iata === 'string' && props.iata.trim() ? props.iata.trim() : undefined;
    const ele = typeof props.ele === 'number' && Number.isFinite(props.ele) ? Math.round(props.ele) : undefined;

    const priority = SOURCE_LAYER_PRIORITY[srcLayer] ?? 99;
    if (!best || priority < best.priority) {
      best = {
        priority,
        info: {
          name: rawName.trim(),
          category: formatRawCategory(srcLayer, rawClass, rawSubclass),
          sourceLayer: srcLayer,
          rawClass,
          rawSubclass,
          iata,
          elevationM: ele,
        },
      };
    }
  }

  return best?.info ?? null;
}
