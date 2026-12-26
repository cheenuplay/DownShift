// GEAR Up: DownShift - time of day lighting.
// Pure function of the hour (0-24). Sunrise and sunset blend smoothly through
// dawn and dusk. No rendering dependencies.

export type TimeOfDay = 'dawn' | 'day' | 'sunset' | 'night';

export interface RGB { r: number; g: number; b: number; }

export interface SkyLighting {
  hour: number;
  timeOfDay: TimeOfDay;
  sunAltitude: number;   // -1 (below horizon) to 1 (noon)
  sunAzimuth: number;    // radians, 0 facing -Z, positive yaw left
  sunColor: RGB;
  moonColor: RGB;
  skyLow: RGB;           // horizon color
  skyHigh: RGB;          // zenith color
  fogColor: RGB;
  fogNear: number;
  fogFar: number;
  ambientIntensity: number;
  starIntensity: number; // 0..1
  sunIntensity: number;  // 0..1 directional light strength
  moonIntensity: number; // 0..1
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function smoothStep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function lerpColor(a: RGB, b: RGB, t: number): RGB {
  const s = smoothStep(clamp01(t));
  return {
    r: a.r + (b.r - a.r) * s,
    g: a.g + (b.g - a.g) * s,
    b: a.b + (b.b - a.b) * s,
  };
}

function rgb(r: number, g: number, b: number): RGB {
  return { r, g, b };
}

// Anchor colors for key times of day.
const NIGHT = { skyLow: rgb(0.02, 0.03, 0.06), skyHigh: rgb(0.0, 0.0, 0.02), fog: rgb(0.02, 0.02, 0.04) };
const DAWN = { skyLow: rgb(0.9, 0.5, 0.35), skyHigh: rgb(0.3, 0.2, 0.45), fog: rgb(0.35, 0.25, 0.2) };
const DAY = { skyLow: rgb(0.79, 0.86, 0.82), skyHigh: rgb(0.24, 0.47, 0.58), fog: rgb(0.79, 0.86, 0.82) };
const SUNSET = { skyLow: rgb(1.0, 0.45, 0.2), skyHigh: rgb(0.5, 0.15, 0.25), fog: rgb(0.45, 0.25, 0.2) };

const SUN_COLOR = rgb(1.0, 0.92, 0.8);
const MOON_COLOR = rgb(0.75, 0.85, 1.0);

export function sunAltitudeAtHour(hour: number): number {
  // Hour 6 = sunrise (0), 12 = noon (1), 18 = sunset (0), night = below horizon.
  return Math.sin(((hour - 6) / 12) * Math.PI);
}

export function timeOfDayLighting(hour: number): SkyLighting {
  const h = Math.max(0, Math.min(24, hour));
  const altitude = sunAltitudeAtHour(h);
  const dayTime = altitude > 0;

  let timeOfDay: TimeOfDay;
  if (h >= 5 && h < 7) timeOfDay = 'dawn';
  else if (h >= 7 && h < 18) timeOfDay = 'day';
  else if (h >= 18 && h < 21) timeOfDay = 'sunset';
  else timeOfDay = 'night';

  // Blend sky/fog colors across dawn/day/sunset/night boundaries.
  let skyLow = DAY.skyLow;
  let skyHigh = DAY.skyHigh;
  let fog = DAY.fog;
  if (timeOfDay === 'dawn') {
    const t = smoothStep((h - 5) / 2);
    skyLow = lerpColor(NIGHT.skyLow, DAWN.skyLow, t);
    skyHigh = lerpColor(NIGHT.skyHigh, DAWN.skyHigh, t);
    fog = lerpColor(NIGHT.fog, DAWN.fog, t);
  } else if (timeOfDay === 'day' && h < 8) {
    const t = smoothStep((h - 7) / 1);
    skyLow = lerpColor(DAWN.skyLow, DAY.skyLow, t);
    skyHigh = lerpColor(DAWN.skyHigh, DAY.skyHigh, t);
    fog = lerpColor(DAWN.fog, DAY.fog, t);
  } else if (timeOfDay === 'sunset') {
    const t = smoothStep((h - 18) / 3);
    skyLow = lerpColor(DAY.skyLow, SUNSET.skyLow, t);
    skyHigh = lerpColor(DAY.skyHigh, SUNSET.skyHigh, t);
    fog = lerpColor(DAY.fog, SUNSET.fog, t);
  } else if (timeOfDay === 'night') {
    const t = smoothStep((h - 21) / 3);
    skyLow = lerpColor(SUNSET.skyLow, NIGHT.skyLow, t);
    skyHigh = lerpColor(SUNSET.skyHigh, NIGHT.skyHigh, t);
    fog = lerpColor(SUNSET.fog, NIGHT.fog, t);
    // Wrap from midnight back to pre-dawn night.
    if (h < 5) {
      const t2 = smoothStep(h / 5);
      skyLow = lerpColor(NIGHT.skyLow, DAWN.skyLow, t2);
      skyHigh = lerpColor(NIGHT.skyHigh, DAWN.skyHigh, t2);
      fog = lerpColor(NIGHT.fog, DAWN.fog, t2);
    }
  }

  const sun = dayTime ? Math.max(0, altitude) : 0;
  const moon = dayTime ? 0 : Math.max(0, -altitude);

  // Sun/moon azimuth: noon at heading 0, moves toward sunset (left/positive yaw) through the day.
  const azimuth = ((h - 6) / 12) * Math.PI;

  const fogFar = dayTime ? 700 : 320;
  const fogNear = dayTime ? 140 : 60;
  const ambient = dayTime ? 1.1 : 0.15;
  const starIntensity = dayTime ? 0 : smoothStep(Math.max(0, -altitude) * 1.2);

  return {
    hour: h,
    timeOfDay,
    sunAltitude: altitude,
    sunAzimuth: azimuth,
    sunColor: SUN_COLOR,
    moonColor: MOON_COLOR,
    skyLow,
    skyHigh,
    fogColor: fog,
    fogNear,
    fogFar,
    ambientIntensity: ambient,
    starIntensity,
    sunIntensity: dayTime ? 0.5 + sun * 2.2 : 0,
    moonIntensity: moon,
  };
}
