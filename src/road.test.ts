import { describe, expect, it } from 'vitest';
import {
  MAX_CURVATURE_RATE,
  MAX_ROAD_CURVATURE,
  ProceduralRoad,
  ROAD_SAMPLE_SPACING,
} from './road';
import { LANE_OFFSETS, ONCOMING_LANE_OFFSETS, SAME_DIRECTION_LANE_OFFSETS } from './track';

describe('ProceduralRoad', () => {
  it('creates an identical centerline from a replay seed', () => {
    const first = new ProceduralRoad('replay-seed');
    const second = new ProceduralRoad('replay-seed');
    first.generateTo(10_000);
    second.generateTo(10_000);
    expect(first.samples).toEqual(second.samples);
  });

  it('creates a different centerline for a different seed', () => {
    const first = new ProceduralRoad('seed-one');
    const second = new ProceduralRoad('seed-two');
    first.generateTo(4_000);
    second.generateTo(4_000);
    expect(first.samples).not.toEqual(second.samples);
  });

  it('smoothly limits neighboring curvature changes', () => {
    const road = new ProceduralRoad('curvature-test');
    road.generateTo(20_000);
    const maxStep = MAX_CURVATURE_RATE * ROAD_SAMPLE_SPACING + 1e-8;
    const smooth = road.samples.slice(1).every(
      (sample, index) => Math.abs(sample.curvature - road.samples[index].curvature) <= maxStep,
    );
    expect(smooth).toBe(true);
  });

  it('keeps every road section within the declared maximum curvature', () => {
    const road = new ProceduralRoad('maximum-curvature-test');
    road.generateTo(20_000);
    expect(road.samples.every(
      (sample) => Math.abs(sample.curvature) <= MAX_ROAD_CURVATURE,
    )).toBe(true);
  });

  it('keeps the centerline finite over 20 km', () => {
    const road = new ProceduralRoad('long-run');
    road.generateTo(20_000);
    expect(road.samples[road.samples.length - 1].distance).toBeGreaterThanOrEqual(20_000);
    const finite = road.samples.every((sample) =>
      Number.isFinite(sample.distance) &&
      Number.isFinite(sample.x) &&
      Number.isFinite(sample.y) &&
      Number.isFinite(sample.z) &&
      Number.isFinite(sample.heading) &&
      Number.isFinite(sample.curvature) &&
      Number.isFinite(sample.grade),
    );
    expect(finite).toBe(true);
  });

  it('uses mirrored eight-lane expressway offsets (4 lanes each side)', () => {
    expect(LANE_OFFSETS).toEqual([-2.5, -6.1, -9.7, -13.3, 2.5, 6.1, 9.7, 13.3]);
    expect(ONCOMING_LANE_OFFSETS).toEqual([-2.5, -6.1, -9.7, -13.3]);
    expect(SAME_DIRECTION_LANE_OFFSETS).toEqual([2.5, 6.1, 9.7, 13.3]);
  });
});
