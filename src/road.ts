import * as THREE from 'three';

export const ROAD_SAMPLE_SPACING = 2;
export const MAX_CURVATURE_RATE = 0.0012;
export const MAX_ROAD_CURVATURE = 0.018;
export const MAX_GRADE = 0.08;

export type Biome = 'forest' | 'desert' | 'autumn' | 'snow';

export interface RoadSample {
  distance: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  curvature: number;
  grade: number;
  biome: Biome;
}

export interface NearestRoadPoint {
  distance: number;
  lateral: number;
  heading: number;
  distanceFromCenter: number;
}

export interface RoadSurfaceSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  lateral: THREE.Vector3;
  pitch: number;
  roll: number;
}

const BIOMES: readonly Biome[] = ['forest', 'desert', 'autumn', 'snow'];
const smoothStep = (t: number): number => t * t * (3 - 2 * t);

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export class ProceduralRoad {
  readonly samples: RoadSample[] = [];
  seedText = '0';
  seedValue = 0;
  readonly curviness: number;
  readonly hilliness: number;
  private random: () => number = createRandom(0);
  private scenerySeed = 0;
  private segmentStart = -100;
  private segmentEnd = -100;
  private segmentStartCurvature = 0;
  private segmentTargetCurvature = 0;
  private segmentStartGrade = 0;
  private segmentTargetGrade = 0;
  private nextBiomeDistance = 0;
  readonly fixedBiome: Biome | null;

  constructor(seed = '0', curviness = 5, hilliness = 4, fixedBiome: Biome | null = null) {
    this.curviness = Math.max(0, Math.min(10, curviness));
    this.hilliness = Math.max(0, Math.min(10, hilliness));
    this.fixedBiome = fixedBiome;
    this.reset(seed);
  }

  reset(seed: string): void {
    const text = seed.trim() || this.randomSeedText();
    this.seedText = text;
    this.seedValue = hashSeed(text);
    this.scenerySeed = (this.seedValue ^ 0x5f3759df) >>> 0;
    this.random = createRandom(this.seedValue);
    this.samples.length = 0;
    this.segmentStart = -100;
    this.segmentEnd = -100;
    this.segmentStartCurvature = 0;
    this.segmentTargetCurvature = 0;
    this.segmentStartGrade = 0;
    this.segmentTargetGrade = 0;
    this.nextBiomeDistance = this.random() * 2000 + 1000;
    this.samples.push({
      distance: -100,
      x: 0,
      y: 0,
      z: -100,
      heading: 0,
      curvature: 0,
      grade: 0,
      biome: this.fixedBiome ?? BIOMES[Math.floor(this.random() * BIOMES.length)],
    });
    this.generateTo(0);
  }

  generateTo(distance: number): void {
    if (!Number.isFinite(distance)) throw new RangeError('Road distance must be finite');
    let current = this.samples[this.samples.length - 1];
    while (current.distance < distance) {
      if (current.distance >= this.segmentEnd - 1e-8) this.beginSegment(current);
      const step = Math.min(ROAD_SAMPLE_SPACING, this.segmentEnd - current.distance);
      if (step <= 1e-8) {
        this.segmentEnd = current.distance;
        continue;
      }

      const nextDistance = current.distance + step;
      const t = Math.min(1, (nextDistance - this.segmentStart) / (this.segmentEnd - this.segmentStart));
      const blend = smoothStep(t);
      const curvature =
        this.segmentStartCurvature +
        (this.segmentTargetCurvature - this.segmentStartCurvature) * blend;
      const grade =
        this.segmentStartGrade + (this.segmentTargetGrade - this.segmentStartGrade) * blend;
      const heading = current.heading + ((current.curvature + curvature) / 2) * step;
      const middleHeading = (current.heading + heading) / 2;
      const nextBiome = this.biomeForDistance(nextDistance, current.biome);
      current = {
        distance: nextDistance,
        x: current.x - Math.sin(middleHeading) * step,
        y: current.y + Math.sin((current.grade + grade) / 2) * step,
        z: current.z - Math.cos(middleHeading) * step,
        heading,
        curvature,
        grade,
        biome: nextBiome,
      };
      this.samples.push(current);
    }
  }

  sampleAt(distance: number): RoadSample {
    this.generateTo(distance);
    const lastIndex = this.samples.length - 1;
    if (distance <= this.samples[0].distance) return { ...this.samples[0] };
    if (distance >= this.samples[lastIndex].distance) return { ...this.samples[lastIndex] };

    let low = 0;
    let high = lastIndex;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (this.samples[middle].distance <= distance) low = middle;
      else high = middle;
    }
    const a = this.samples[low];
    const b = this.samples[high];
    const t = (distance - a.distance) / (b.distance - a.distance);
    return {
      distance,
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      heading: a.heading + (b.heading - a.heading) * t,
      curvature: a.curvature + (b.curvature - a.curvature) * t,
      grade: a.grade + (b.grade - a.grade) * t,
      biome: t < 0.5 ? a.biome : b.biome,
    };
  }

  sample(distance: number, lateralOffset = 0): RoadSurfaceSample {
    const center = this.sampleAt(distance);
    const pitch = center.grade;
    const cosPitch = Math.cos(pitch);
    const tangent = new THREE.Vector3(
      -Math.sin(center.heading) * cosPitch,
      Math.sin(pitch),
      -Math.cos(center.heading) * cosPitch,
    ).normalize();
    const lateral = new THREE.Vector3(Math.cos(center.heading), 0, -Math.sin(center.heading));
    const normal = lateral.clone().cross(tangent).normalize();
    const position = new THREE.Vector3(center.x, center.y, center.z)
      .addScaledVector(lateral, lateralOffset);
    return { position, tangent, normal, lateral, pitch, roll: 0 };
  }

  nearestPoint(x: number, z: number, hintDistance: number, searchMeters = 250): NearestRoadPoint {
    this.generateTo(hintDistance + searchMeters);
    const start = Math.max(this.samples[0].distance, hintDistance - searchMeters);
    const end = hintDistance + searchMeters;
    const startIndex = Math.max(0, Math.floor((start - this.samples[0].distance) / ROAD_SAMPLE_SPACING));
    const endIndex = Math.min(this.samples.length - 2, Math.ceil((end - this.samples[0].distance) / ROAD_SAMPLE_SPACING));
    let nearest: NearestRoadPoint = {
      distance: hintDistance,
      lateral: 0,
      heading: 0,
      distanceFromCenter: Number.POSITIVE_INFINITY,
    };

    for (let i = startIndex; i <= endIndex; i += 1) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segmentLengthSquared = dx * dx + dz * dz;
      const fraction = segmentLengthSquared > 0
        ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / segmentLengthSquared))
        : 0;
      const nearestX = a.x + dx * fraction;
      const nearestZ = a.z + dz * fraction;
      const offsetX = x - nearestX;
      const offsetZ = z - nearestZ;
      const distanceFromCenter = Math.hypot(offsetX, offsetZ);
      if (distanceFromCenter >= nearest.distanceFromCenter) continue;

      const heading = a.heading + (b.heading - a.heading) * fraction;
      nearest = {
        distance: a.distance + (b.distance - a.distance) * fraction,
        lateral: offsetX * Math.cos(heading) - offsetZ * Math.sin(heading),
        heading,
        distanceFromCenter,
      };
    }
    return nearest;
  }

  randomAt(distance: number, salt: number): number {
    let value = (this.scenerySeed ^ Math.imul(Math.floor(distance * 8), 0x45d9f3b) ^ salt) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
  }

  private beginSegment(from: RoadSample): void {
    const segmentLength = (20 + Math.floor(this.random() * 81)) * ROAD_SAMPLE_SPACING;
    this.segmentStart = from.distance;
    this.segmentEnd = from.distance + segmentLength;
    this.segmentStartCurvature = from.curvature;
    this.segmentTargetCurvature = this.chooseCurvature();
    const maxChange = MAX_CURVATURE_RATE * segmentLength / 1.5;
    this.segmentTargetCurvature = Math.max(
      from.curvature - maxChange,
      Math.min(from.curvature + maxChange, this.segmentTargetCurvature),
    );
    this.segmentStartGrade = from.grade;
    this.segmentTargetGrade = (this.random() - 0.5) * MAX_GRADE * (this.hilliness / 10);
  }

  private chooseCurvature(): number {
    // Curviness 0 = almost straight, 10 = frequent tight bends. The straight
    // share fades out as curviness rises and bend magnitudes are scaled by
    // curviness / 10. The result is always clamped by MAX_ROAD_CURVATURE below.
    const roll = this.random();
    const straightChance = 0.28 * (1 - this.curviness / 10);
    if (roll < straightChance) return 0;
    const tier = this.random();
    let magnitude: number;
    if (tier < 0.35) magnitude = 0.002 + this.random() * 0.002;
    else if (tier < 0.65) magnitude = 0.005 + this.random() * 0.004;
    else if (tier < 0.85) magnitude = 0.01 + this.random() * 0.006;
    else magnitude = 0.016 + this.random() * (MAX_ROAD_CURVATURE - 0.016);
    magnitude *= this.curviness / 10;
    return (this.random() < 0.5 ? -1 : 1) * magnitude;
  }

  private biomeForDistance(distance: number, previous: Biome): Biome {
    if (this.fixedBiome !== null) return this.fixedBiome;
    if (distance < this.nextBiomeDistance) return previous;
    let biome = previous;
    while (biome === previous) biome = BIOMES[Math.floor(this.random() * BIOMES.length)];
    this.nextBiomeDistance = distance + 1000 + this.random() * 2000;
    return biome;
  }

  private randomSeedText(): string {
    if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
      const value = new Uint32Array(1);
      crypto.getRandomValues(value);
      return value[0].toString(16);
    }
    return Math.floor(Math.random() * 0xffffffff).toString(16);
  }
}
