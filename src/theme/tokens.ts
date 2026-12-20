/**
 * MAUSAM DESIGN SYSTEM TOKENS — OBSIDIAN × COBALT × AMBER-CORAL
 * Palette: Obsidian (#090A0F) · Slate (#11131B) · Elevated (#171A25)
 *          Cobalt (#3B82F6) · Amber-Coral (#F97316) · Alert (#EF4444)
 * Strictly zero green, lime, emerald, teal, or mint hues.
 */

export const MAUSAM_BRAND = {
  name: 'MAUSAM',
  tagline: 'Atmospheric Intelligence Platform',
  descriptor: 'National Atmospheric Intelligence & Environmental Observation for India',
} as const;

export const tokens = {
  colors: {
    // 1. Core Brand & Surface Tokens
    primary: '#3B82F6',        // Cobalt Accent
    primaryDark: '#2563EB',    // Deep Cobalt
    primaryLight: '#60A5FA',   // Bright Cobalt
    secondary: '#F97316',      // Signal Amber-Coral
    ice: '#93C5FD',            // Cool Sky Highlight

    // 2. Severity Colors (Strictly Zero Green)
    severity: {
      normal: '#3B82F6',       // Cobalt — No Warning
      watch: '#F59E0B',        // Amber — Watch / Be Aware
      alert: '#F97316',        // Amber-Coral — Alert / Be Prepared
      warning: '#EF4444',      // Red — Severe Warning / Take Action
      unknown: '#6C7386',      // Muted Slate — Unknown / Unavailable
    },

    // 3. Semantic Weather Data Colors
    weather: {
      clear: '#F59E0B',
      sunny: '#F59E0B',
      cloudy: '#A1A8B9',
      rain: '#3B82F6',
      rainy: '#3B82F6',
      storm: '#F97316',
      snow: '#93C5FD',
      fog: '#A1A8B9',
      mist: '#A1A8B9',
      heat: '#F97316',
      cold: '#93C5FD',
      wind: '#60A5FA',
      duststorm: '#F59E0B',
      unknown: '#6C7386',
    },

    // 4. Semantic Status System
    status: {
      good: '#60A5FA',
      warning: '#F59E0B',
      prepare: '#F97316',
      danger: '#EF4444',
      info: '#93C5FD',
    },

    // 5. Obsidian × Slate Dark Surfaces
    dark: {
      background: '#090A0F',
      backgroundAlt: '#0E1017',
      surface: '#11131B',
      surfaceSecondary: '#171A25',
      surfaceHover: '#1E2230',
      textPrimary: '#F5F7FB',
      textSecondary: '#A1A8B9',
      textMuted: '#6C7386',
      border: 'rgba(255, 255, 255, 0.08)',
      borderSubtle: 'rgba(255, 255, 255, 0.06)',
      borderHover: 'rgba(255, 255, 255, 0.16)',
    },

    // 6. Cool Paper Light Surfaces (Optional User-Selected Light Mode)
    light: {
      background: '#F5F7FB',
      surface: '#FFFFFF',
      surfaceRaised: '#FFFFFF',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      textMuted: '#64748B',
      border: 'rgba(15, 23, 42, 0.11)',
    },

    // 7. Kinetic Atmospheric Gradients
    gradients: {
      daySky: 'linear-gradient(145deg, rgba(245, 158, 11, 0.09) 0%, #11131B 100%)',
      sunset: 'linear-gradient(145deg, rgba(249, 115, 22, 0.11) 0%, #11131B 100%)',
      night: 'linear-gradient(145deg, #11131B 0%, #090A0F 100%)',
      storm: 'linear-gradient(145deg, rgba(239, 68, 68, 0.11) 0%, #11131B 100%)',
    },

    // 8. Spatial 3D Canvas & Instrument HUD Tokens
    spatial: {
      canvasVoid: '#090A0F',
      oceanBase: '#0C111E',
      landRelief: '#222738',
      hudSurface: 'rgba(17, 19, 27, 0.94)',
      hudSurfaceElevated: 'rgba(23, 26, 37, 0.97)',
      hudBorder: 'rgba(255, 255, 255, 0.09)',
      hudBorderStrong: 'rgba(255, 255, 255, 0.16)',
      primaryBrass: '#3B82F6',
      precipitationTeal: '#60A5FA',
      windMoss: '#93C5FD',
      clearGreen: '#3B82F6',
      watchAmber: '#F59E0B',
      alertOrange: '#F97316',
      severeRed: '#EF4444',
    },
  },

  typography: {
    displayFamily: '"Manrope", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontFamily: '"Manrope", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serifFamily: '"DM Serif Display", Georgia, Cambria, "Times New Roman", serif',
    monoFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    display: 'font-display',
  },

  spacing: {
    1: '4px',
    2: '8px',
    3: '12px',
    4: '16px',
    6: '24px',
    8: '32px',
    12: '48px',
    16: '64px',
  },

  radii: {
    button: '8px',
    card: '12px',
    panel: '12px',
    hero: '18px',
    pill: '9999px',
  },
} as const;

export type WeatherVisualState =
  | 'clear'
  | 'cloudy'
  | 'rainy'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'heat'
  | 'cold'
  | 'unknown';

export interface VisualStateConfig {
  state: WeatherVisualState;
  label: string;
  icon: string;
  accentColor: string;
  badgeBg: string;
  badgeText: string;
  gradient: string;
  surfaceBg: string;
  ambientGlow: string;
}

export const WEATHER_VISUAL_CONFIGS: Record<WeatherVisualState, VisualStateConfig> = {
  clear: {
    state: 'clear',
    label: 'Clear Skies',
    icon: 'sunny',
    accentColor: tokens.colors.weather.clear,
    badgeBg: 'rgba(245, 158, 11, 0.14)',
    badgeText: '#F59E0B',
    gradient: tokens.colors.gradients.daySky,
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(245, 158, 11, 0.09)',
  },
  cloudy: {
    state: 'cloudy',
    label: 'Partly Cloudy',
    icon: 'partly_cloudy_day',
    accentColor: tokens.colors.weather.cloudy,
    badgeBg: 'rgba(161, 168, 185, 0.12)',
    badgeText: '#A1A8B9',
    gradient: 'linear-gradient(135deg, rgba(30, 34, 48, 0.72) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(161, 168, 185, 0.06)',
  },
  rainy: {
    state: 'rainy',
    label: 'Rain Showers',
    icon: 'rainy',
    accentColor: tokens.colors.weather.rainy,
    badgeBg: 'rgba(59, 130, 246, 0.15)',
    badgeText: '#60A5FA',
    gradient: 'linear-gradient(135deg, rgba(59, 130, 246, 0.12) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(59, 130, 246, 0.1)',
  },
  storm: {
    state: 'storm',
    label: 'Thunderstorm',
    icon: 'thunderstorm',
    accentColor: tokens.colors.weather.storm,
    badgeBg: 'rgba(249, 115, 22, 0.15)',
    badgeText: '#F97316',
    gradient: tokens.colors.gradients.storm,
    surfaceBg: '#171A25',
    ambientGlow: 'rgba(249, 115, 22, 0.12)',
  },
  snow: {
    state: 'snow',
    label: 'Snow / Flurries',
    icon: 'ac_unit',
    accentColor: tokens.colors.weather.snow,
    badgeBg: 'rgba(147, 197, 253, 0.14)',
    badgeText: '#93C5FD',
    gradient: 'linear-gradient(135deg, rgba(147, 197, 253, 0.12) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(147, 197, 253, 0.08)',
  },
  fog: {
    state: 'fog',
    label: 'Dense Fog & Mist',
    icon: 'foggy',
    accentColor: tokens.colors.weather.fog,
    badgeBg: 'rgba(161, 168, 185, 0.14)',
    badgeText: '#A1A8B9',
    gradient: 'linear-gradient(135deg, rgba(30, 34, 48, 0.72) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(161, 168, 185, 0.07)',
  },
  heat: {
    state: 'heat',
    label: 'Heatwave Alert',
    icon: 'local_fire_department',
    accentColor: tokens.colors.weather.heat,
    badgeBg: 'rgba(249, 115, 22, 0.18)',
    badgeText: '#FB923C',
    gradient: 'linear-gradient(135deg, rgba(249, 115, 22, 0.14) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(249, 115, 22, 0.12)',
  },
  cold: {
    state: 'cold',
    label: 'Coldwave Advisory',
    icon: 'severe_cold',
    accentColor: tokens.colors.weather.cold,
    badgeBg: 'rgba(147, 197, 253, 0.16)',
    badgeText: '#93C5FD',
    gradient: 'linear-gradient(135deg, rgba(147, 197, 253, 0.12) 0%, #11131B 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(147, 197, 253, 0.1)',
  },
  unknown: {
    state: 'unknown',
    label: 'Observational',
    icon: 'thermostat',
    accentColor: tokens.colors.weather.unknown,
    badgeBg: 'rgba(108, 115, 134, 0.14)',
    badgeText: '#A1A8B9',
    gradient: 'linear-gradient(135deg, #171A25 0%, #090A0F 100%)',
    surfaceBg: '#11131B',
    ambientGlow: 'rgba(108, 115, 134, 0.05)',
  },
};

export function resolveVisualState(
  condition: string,
  weatherType: string,
  temp?: number,
  isRainingNow?: boolean
): VisualStateConfig {
  const c = (condition || '').toLowerCase();
  const t = (weatherType || '').toLowerCase();

  if (isRainingNow || t === 'rain' || c.includes('rain') || c.includes('drizzle') || c.includes('shower')) {
    if (t === 'thunderstorm' || c.includes('thunder') || c.includes('lightning') || c.includes('squall')) {
      return WEATHER_VISUAL_CONFIGS.storm;
    }
    return WEATHER_VISUAL_CONFIGS.rainy;
  }

  if (t === 'thunderstorm' || c.includes('thunder') || c.includes('storm')) {
    return WEATHER_VISUAL_CONFIGS.storm;
  }

  if (t === 'fog' || c.includes('fog') || c.includes('mist') || c.includes('haze')) {
    return WEATHER_VISUAL_CONFIGS.fog;
  }

  if (c.includes('snow') || c.includes('blizzard') || c.includes('ice')) {
    return WEATHER_VISUAL_CONFIGS.snow;
  }

  if (typeof temp === 'number' && temp >= 40) {
    return WEATHER_VISUAL_CONFIGS.heat;
  }

  if (typeof temp === 'number' && temp <= 5) {
    return WEATHER_VISUAL_CONFIGS.cold;
  }

  if (c.includes('cloud') || c.includes('overcast')) {
    return WEATHER_VISUAL_CONFIGS.cloudy;
  }

  if (t === 'sunny' || c.includes('clear') || c.includes('sun')) {
    return WEATHER_VISUAL_CONFIGS.clear;
  }

  return WEATHER_VISUAL_CONFIGS.cloudy;
}
