// GEAR Up: DownShift - map code encoding/decoding.
// Encodes seed plus all map settings into a short shareable string and decodes
// it back. Never throws: malformed codes produce a friendly error result.
//
// Format: GU1-<seed>-<biome><tod><HH><weather><CC><hh><d><q><g>
//   GU1        version prefix
//   <seed>     road seed (any non-empty text, first '-' separates it)
//   <biome>    m=mixed, f=forest, d=desert, s=snow, a=autumn
//   <tod>      0=dawn, 1=day, 2=sunset, 3=night
//   <HH>       hour 00-24
//   <weather>  c=clear, l=cloudy, r=rain, h=heavy rain, g=fog, w=snowfall
//   <CC>       curviness 00-10
//   <hh>       hilliness 00-10
//   <d>        1=low, 2=medium, 3=high scenery density
//   <q>        f=fast, m=medium, h=high quality
//   <g>        0=weather grip off, 1=on
//
// Example: GU1-abcd1234-f214c05042m1
//   seed=abcd1234, forest, day 14:00, clear, curviness 5, hilliness 4,
//   medium density, medium quality, grip off

import type { MapSettings } from './map-settings';
import { MAP_PRESETS, mapGenerationSeed, mapPresetSeed } from './map-settings';

const VERSION = 'GU1';
const CODE_SEGMENTS = 3;
const SETTINGS_WIDTH = 12;

interface CodeChars {
  biome: string;
  tod: string;
  hour: string;
  weather: string;
  curviness: string;
  hilliness: string;
  density: string;
  quality: string;
  grip: string;
}

const BIOME_FROM_CHAR: Record<string, MapSettings['biome']> = {
  m: 'mixed',
  f: 'forest',
  d: 'desert',
  s: 'snow',
  a: 'autumn',
};
const BIOME_TO_CHAR: Record<MapSettings['biome'], string> = {
  mixed: 'm',
  forest: 'f',
  desert: 'd',
  snow: 's',
  autumn: 'a',
};

const TOD_FROM_CHAR: Record<string, MapSettings['timeOfDay']> = {
  '0': 'dawn',
  '1': 'day',
  '2': 'sunset',
  '3': 'night',
};
const TOD_TO_CHAR: Record<MapSettings['timeOfDay'], string> = {
  dawn: '0',
  day: '1',
  sunset: '2',
  night: '3',
};

const WEATHER_FROM_CHAR: Record<string, MapSettings['weather']> = {
  c: 'clear',
  l: 'cloudy',
  r: 'rain',
  h: 'heavy-rain',
  g: 'fog',
  w: 'snowfall',
};
const WEATHER_TO_CHAR: Record<MapSettings['weather'], string> = {
  clear: 'c',
  cloudy: 'l',
  rain: 'r',
  'heavy-rain': 'h',
  fog: 'g',
  snowfall: 'w',
};

const DENSITY_FROM_CHAR: Record<string, MapSettings['sceneryDensity']> = {
  '1': 'low',
  '2': 'medium',
  '3': 'high',
};
const DENSITY_TO_CHAR: Record<MapSettings['sceneryDensity'], string> = {
  low: '1',
  medium: '2',
  high: '3',
};

const QUALITY_FROM_CHAR: Record<string, MapSettings['quality']> = {
  f: 'fast',
  m: 'medium',
  h: 'high',
};
const QUALITY_TO_CHAR: Record<MapSettings['quality'], string> = {
  fast: 'f',
  medium: 'm',
  high: 'h',
};

export interface MapCodeOk {
  ok: true;
  settings: MapSettings;
}
export interface MapCodeErr {
  ok: false;
  error: string;
}
export type MapCodeResult = MapCodeOk | MapCodeErr;

function digitPair(value: number): string {
  return String(Math.max(0, Math.min(10, Math.floor(value)))).padStart(2, '0');
}

function parseDigitPair(text: string, minimum: number, maximum: number): number | null {
  if (text.length !== 2 || !/^\d{2}$/.test(text)) return null;
  const value = Number.parseInt(text, 10);
  if (!Number.isFinite(value) || value < minimum || value > maximum) return null;
  return value;
}

export function encodeMapCode(settings: MapSettings): string {
  const hour = Math.max(0, Math.min(24, Math.floor(settings.hour)));
  const curviness = Math.max(0, Math.min(10, Math.floor(settings.curviness)));
  const hilliness = Math.max(0, Math.min(10, Math.floor(settings.hilliness)));
  const body =
    BIOME_TO_CHAR[settings.biome] +
    TOD_TO_CHAR[settings.timeOfDay] +
    digitPair(hour) +
    WEATHER_TO_CHAR[settings.weather] +
    digitPair(curviness) +
    digitPair(hilliness) +
    DENSITY_TO_CHAR[settings.sceneryDensity] +
    QUALITY_TO_CHAR[settings.quality] +
    (settings.weatherAffectsGrip ? '1' : '0');
  return `${VERSION}-${mapGenerationSeed(settings)}-${body}`;
}
export function decodeMapCode(code: string): MapCodeResult {
  try {
    if (typeof code !== 'string' || code.length === 0) {
      return { ok: false, error: 'Map code is empty.' };
    }
    const trimmed = code.trim();
    if (!trimmed.startsWith(`${VERSION}-`)) {
      return { ok: false, error: 'Unknown map code version.' };
    }
    const parts = trimmed.split('-');
    if (parts.length !== CODE_SEGMENTS) {
      return { ok: false, error: 'Map code is malformed.' };
    }
    const [, seed, body] = parts;
    if (typeof seed !== 'string' || seed.length === 0) {
      return { ok: false, error: 'Map code is missing a seed.' };
    }
    if (typeof body !== 'string' || body.length !== SETTINGS_WIDTH) {
      return { ok: false, error: 'Map code settings section is malformed.' };
    }

    const chars: CodeChars = {
      biome: body[0],
      tod: body[1],
      hour: body.slice(2, 4),
      weather: body[4],
      curviness: body.slice(5, 7),
      hilliness: body.slice(7, 9),
      density: body[9],
      quality: body[10],
      grip: body[11],
    };

    const biome = BIOME_FROM_CHAR[chars.biome];
    if (!biome) {
      return { ok: false, error: 'Map code contains an invalid biome.' };
    }
    const timeOfDay = TOD_FROM_CHAR[chars.tod];
    if (!timeOfDay) {
      return { ok: false, error: 'Map code contains an invalid time of day.' };
    }
    const hour = parseDigitPair(chars.hour, 0, 24);
    if (hour === null) {
      return { ok: false, error: 'Map code contains an invalid hour.' };
    }
    const weather = WEATHER_FROM_CHAR[chars.weather];
    if (!weather) {
      return { ok: false, error: 'Map code contains an invalid weather.' };
    }
    const curviness = parseDigitPair(chars.curviness, 0, 10);
    if (curviness === null) {
      return { ok: false, error: 'Map code contains an invalid curviness.' };
    }
    const hilliness = parseDigitPair(chars.hilliness, 0, 10);
    if (hilliness === null) {
      return { ok: false, error: 'Map code contains an invalid hilliness.' };
    }
    const sceneryDensity = DENSITY_FROM_CHAR[chars.density];
    if (!sceneryDensity) {
      return { ok: false, error: 'Map code contains an invalid scenery density.' };
    }
    const quality = QUALITY_FROM_CHAR[chars.quality];
    if (!quality) {
      return { ok: false, error: 'Map code contains an invalid quality.' };
    }
    if (chars.grip !== '0' && chars.grip !== '1') {
      return { ok: false, error: 'Map code contains an invalid grip setting.' };
    }

    const preset = MAP_PRESETS.find((candidate) => mapPresetSeed(candidate.label) === seed);
    const settings: MapSettings = {
      seed: preset ? '' : seed,
      mapSource: preset ? 'preset' : 'seed',
      presetName: preset?.label ?? null,
      biome,
      timeOfDay,
      hour,
      timePasses: false,
      weather,
      curviness,
      hilliness,
      sceneryDensity,
      weatherAffectsGrip: chars.grip === '1',
      quality,
    };
    return { ok: true, settings };
  } catch (error) {
    return {
      ok: false,
      error: `Unable to read map code: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function parseMapUrlParam(searchParams: URLSearchParams): MapSettings | null {
  const raw = searchParams.get('map');
  if (!raw) return null;
  const result = decodeMapCode(raw);
  if (!result.ok) return null;
  return result.settings;
}

