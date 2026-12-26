// GEAR Up: DownShift - map settings, quality config, presets and daily seed.
// Pure logic: no rendering or audio dependencies.

export type Biome = 'mixed' | 'forest' | 'desert' | 'snow' | 'autumn';
export type TimeOfDay = 'dawn' | 'day' | 'sunset' | 'night';
export type Weather = 'clear' | 'cloudy' | 'rain' | 'heavy-rain' | 'fog' | 'snowfall';
export type SceneryDensity = 'low' | 'medium' | 'high';
export type Quality = 'fast' | 'medium' | 'high';
export type MapGenerationSource = 'seed' | 'preset';

export interface MapSettings {
  seed: string;
  mapSource: MapGenerationSource;
  presetName: string | null;
  biome: Biome;
  timeOfDay: TimeOfDay;
  hour: number;
  timePasses: boolean;
  weather: Weather;
  curviness: number;
  hilliness: number;
  sceneryDensity: SceneryDensity;
  weatherAffectsGrip: boolean;
  quality: Quality;
}

export const DEFAULT_MAP_SETTINGS: MapSettings = {
  seed: '',
  mapSource: 'seed',
  presetName: null,
  biome: 'mixed',
  timeOfDay: 'day',
  hour: 12,
  timePasses: false,
  weather: 'clear',
  curviness: 5,
  hilliness: 4,
  sceneryDensity: 'medium',
  weatherAffectsGrip: false,
  quality: 'medium',
};

export const BIOME_LABELS: Record<Biome, string> = {
  mixed: 'Mixed',
  forest: 'Forest',
  desert: 'Desert',
  snow: 'Snow',
  autumn: 'Autumn',
};

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  dawn: 'Dawn',
  day: 'Day',
  sunset: 'Sunset',
  night: 'Night',
};

export const WEATHER_LABELS: Record<Weather, string> = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  rain: 'Rain',
  'heavy-rain': 'Heavy rain',
  fog: 'Fog',
  snowfall: 'Snowfall',
};

export const SCENERY_DENSITY_LABELS: Record<SceneryDensity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const QUALITY_LABELS: Record<Quality, string> = {
  fast: 'Fast',
  medium: 'Medium',
  high: 'High',
};

export const CURVINESS_MIN = 0;
export const CURVINESS_MAX = 10;
export const CURVINESS_DEFAULT = 5;
export const HILLINESS_MIN = 0;
export const HILLINESS_MAX = 10;
export const HILLINESS_DEFAULT = 4;
export const MAX_GRADE = 0.08; // 8 %

export interface MapPreset {
  label: string;
  description?: string;
  settings: Partial<MapSettings>;
}

export const MAP_PRESETS: readonly MapPreset[] = [
  {
    label: 'Mountain Pass',
    description: 'Twisty alpine forest road at dawn',
    settings: {
      biome: 'forest',
      timeOfDay: 'dawn',
      hour: 6,
      timePasses: false,
      weather: 'clear',
      curviness: 9,
      hilliness: 9,
      sceneryDensity: 'high',
      weatherAffectsGrip: false,
    },
  },
  {
    label: 'Desert Highway',
    description: 'Fast sweeping canyon straightaways',
    settings: {
      biome: 'desert',
      timeOfDay: 'day',
      hour: 14,
      timePasses: false,
      weather: 'clear',
      curviness: 3,
      hilliness: 2,
      sceneryDensity: 'medium',
      weatherAffectsGrip: false,
    },
  },
  {
    label: 'Snow Valley',
    description: 'Icy switchbacks with falling snow',
    settings: {
      biome: 'snow',
      timeOfDay: 'day',
      hour: 10,
      timePasses: false,
      weather: 'snowfall',
      curviness: 6,
      hilliness: 7,
      sceneryDensity: 'medium',
      weatherAffectsGrip: true,
    },
  },
  {
    label: 'Night Run',
    description: 'Midnight touge under starlight',
    settings: {
      biome: 'mixed',
      timeOfDay: 'night',
      hour: 22,
      timePasses: false,
      weather: 'clear',
      curviness: 7,
      hilliness: 4,
      sceneryDensity: 'medium',
      weatherAffectsGrip: false,
    },
  },
  {
    label: 'Rainy Autumn',
    description: 'Wet amber roads at sunset',
    settings: {
      biome: 'autumn',
      timeOfDay: 'sunset',
      hour: 18,
      timePasses: false,
      weather: 'heavy-rain',
      curviness: 6,
      hilliness: 5,
      sceneryDensity: 'high',
      weatherAffectsGrip: true,
    },
  },
  {
    label: 'Alpine Touge',
    description: 'Extreme hairpins in misty dusk',
    settings: {
      biome: 'forest',
      timeOfDay: 'sunset',
      hour: 19,
      timePasses: true,
      weather: 'fog',
      curviness: 10,
      hilliness: 9,
      sceneryDensity: 'high',
      weatherAffectsGrip: false,
    },
  },
];


export function mapPresetSeed(presetName: string): string {
  return `Preset_${presetName}`;
}

export function mapGenerationSeed(settings: MapSettings): string {
  return settings.mapSource === 'preset' && settings.presetName !== null
    ? mapPresetSeed(settings.presetName)
    : settings.seed;
}

// Quality config. Fast mode keeps visuals cheap: plain color changes, no sky
// environment rebuild, reduced or disabled weather particles, half scenery.
export interface QualityConfig {
  scenery: number; // multiplier applied to base scenery count
  rainParticles: number;
  snowParticles: number;
  skyEnvironment: boolean; // rebuild sky environment map when the hour changes
  shadows: boolean;
}

export const QUALITY_CONFIG: Record<Quality, QualityConfig> = {
  fast: { scenery: 0.5, rainParticles: 12, snowParticles: 8, skyEnvironment: false, shadows: false },
  medium: { scenery: 1.0, rainParticles: 48, snowParticles: 32, skyEnvironment: true, shadows: true },
  high: { scenery: 1.5, rainParticles: 96, snowParticles: 64, skyEnvironment: true, shadows: true },
};

export const SCENERY_DENSITY_MULTIPLIER: Record<SceneryDensity, number> = {
  low: 0.5,
  medium: 1.0,
  high: 1.5,
};

// Road surface / scenery palette shared by the 3D renderer and the 2D route
// preview. Kept here so the preview stays pure (no Three.js dependency).
export type RoadBiome = 'forest' | 'desert' | 'autumn' | 'snow';

export interface BiomePalette {
  ground: number;
  foliage: number;
  hill: number;
  fog: number;
}

export const BIOME_PALETTE: Record<RoadBiome, BiomePalette> = {
  forest: { ground: 0x5c7a64, foliage: 0x3a5a42, hill: 0x5a6e64, fog: 0xc9d9d4 },
  desert: { ground: 0xb69b69, foliage: 0x8e8952, hill: 0xa1845d, fog: 0xdcc9a5 },
  autumn: { ground: 0x806c4f, foliage: 0xb15b35, hill: 0x80634c, fog: 0xdac0a0 },
  snow: { ground: 0xc1c9c7, foliage: 0x647c7b, hill: 0xaebcbd, fog: 0xdbe7ed },
};

export function biomeGroundColor(biome: Biome): number {
  if (biome === 'mixed') return BIOME_PALETTE.forest.ground;
  return BIOME_PALETTE[biome].ground;
}

// Base number of roadside trees per 50 m chunk before quality and density.
export const BASE_TREE_COUNT_PER_CHUNK = 12;

export function sceneryTreeCount(quality: Quality, density: SceneryDensity): number {
  const config = QUALITY_CONFIG[quality];
  return Math.max(0, Math.round(BASE_TREE_COUNT_PER_CHUNK * config.scenery * SCENERY_DENSITY_MULTIPLIER[density]));
}

export function weatherParticleCount(weather: Weather, quality: Quality): number {
  const config = QUALITY_CONFIG[quality];
  switch (weather) {
    case 'rain':
      return config.rainParticles;
    case 'heavy-rain':
      return Math.round(config.rainParticles * 2);
    case 'snowfall':
      return config.snowParticles;
    default:
      return 0;
  }
}

export function weatherGripMultiplier(weather: Weather, enabled: boolean): number {
  if (!enabled) return 1;
  switch (weather) {
    case 'rain':
      return 0.8;
    case 'heavy-rain':
      return 0.7;
    case 'snowfall':
      return 0.55;
    default:
      return 1;
  }
}

// Deterministic seed derived from the UTC date. Same date => same seed,
// different dates => different seeds.
export function dailySeed(): string {
  const now = new Date();
  const utc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  return utc.toISOString().slice(0, 10);
}

export function cloneMapSettings(settings: MapSettings): MapSettings {
  return { ...settings };
}

export function isValidMapSettings(settings: unknown): settings is Partial<MapSettings> {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) return false;
  const values = settings as Record<string, unknown>;
  const validEnum = (key: string, options: readonly string[]): boolean =>
    values[key] === undefined || (typeof values[key] === 'string' && options.includes(values[key]));
  const validRange = (key: string, minimum: number, maximum: number): boolean => {
    const value = values[key];
    return value === undefined || (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= minimum &&
      value <= maximum
    );
  };

  return (
    (values.seed === undefined || typeof values.seed === 'string') &&
    validEnum('mapSource', ['seed', 'preset']) &&
    (
      values.presetName === undefined ||
      values.presetName === null ||
      (
        typeof values.presetName === 'string' &&
        MAP_PRESETS.some((preset) => preset.label === values.presetName)
      )
    ) &&
    validEnum('biome', ['mixed', 'forest', 'desert', 'snow', 'autumn']) &&
    validEnum('timeOfDay', ['dawn', 'day', 'sunset', 'night']) &&
    validEnum('weather', ['clear', 'cloudy', 'rain', 'heavy-rain', 'fog', 'snowfall']) &&
    validEnum('sceneryDensity', ['low', 'medium', 'high']) &&
    validEnum('quality', ['fast', 'medium', 'high']) &&
    (values.timePasses === undefined || typeof values.timePasses === 'boolean') &&
    (values.weatherAffectsGrip === undefined || typeof values.weatherAffectsGrip === 'boolean') &&
    validRange('hour', 0, 24) &&
    validRange('curviness', CURVINESS_MIN, CURVINESS_MAX) &&
    validRange('hilliness', HILLINESS_MIN, HILLINESS_MAX)
  );
}
