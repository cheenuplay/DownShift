// GEAR Up: DownShift - route preview data for the setup screen.
// Pure generator: uses the same ProceduralRoad as the game (sampleAt), no
// Three.js and no rendering. Returns bounded, finite data for the 2D canvas.

import { ProceduralRoad } from './road';
import type { MapSettings, RoadBiome } from './map-settings';
import { BIOME_PALETTE, mapGenerationSeed } from './map-settings';
import { timeOfDayLighting } from './time-of-day';

const PREVIEW_DISTANCE_M = 2000;
const PREVIEW_SAMPLE_SPACING_M = 20;

export interface RoutePreviewPoint {
  distance: number;
  x: number;
  z: number;
  y: number;
  heading: number;
  biome: RoadBiome;
}

export interface RoutePreviewData {
  points: RoutePreviewPoint[];
  start: RoutePreviewPoint;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY: number;
    maxY: number;
  };
  totalDistance: number;
  biomeColor: number; // hex ground color for the swatch
  skyLow: string; // CSS rgb string for the sky gradient swatch
  skyHigh: string;
  scaleMeters: number;
}

function sampleColor(value: number): string {
  const channel = Math.max(0, Math.min(255, Math.round(value)));
  return channel.toString();
}

function cssRgb({ r, g, b }: { r: number; g: number; b: number }): string {
  return `rgb(${sampleColor(r * 255)}, ${sampleColor(g * 255)}, ${sampleColor(b * 255)})`;
}

export function generateRoutePreview(settings: MapSettings): RoutePreviewData {
  const road = new ProceduralRoad(
    mapGenerationSeed(settings) || '0',
    settings.curviness,
    settings.hilliness,
    settings.biome === 'mixed' ? null : (settings.biome as RoadBiome),
  );

  const points: RoutePreviewPoint[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let distance = 0; distance <= PREVIEW_DISTANCE_M; distance += PREVIEW_SAMPLE_SPACING_M) {
    const sample = road.sampleAt(distance);
    const { x, y, z } = sample;
    const biome = sample.biome as RoadBiome;
    points.push({
      distance,
      x,
      z,
      y,
      heading: sample.heading,
      biome,
    });
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const first = points[0];
  const lighting = timeOfDayLighting(settings.hour);
  const biomeKey = settings.biome === 'mixed' ? 'forest' : (settings.biome as RoadBiome);

  return {
    points,
    start: first,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      minZ: Number.isFinite(minZ) ? minZ : 0,
      maxZ: Number.isFinite(maxZ) ? maxZ : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
    totalDistance: PREVIEW_DISTANCE_M,
    biomeColor: BIOME_PALETTE[biomeKey].ground,
    skyLow: cssRgb(lighting.skyLow),
    skyHigh: cssRgb(lighting.skyHigh),
    scaleMeters: PREVIEW_DISTANCE_M,
  };
}
