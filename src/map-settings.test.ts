
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_SETTINGS,
  QUALITY_CONFIG,
  dailySeed,
  isValidMapSettings,
  sceneryTreeCount,
  weatherGripMultiplier,
  weatherParticleCount,
} from './map-settings';

describe('map settings', () => {
  it('accepts defaults and valid partial settings', () => {
    expect(isValidMapSettings(DEFAULT_MAP_SETTINGS)).toBe(true);
    expect(isValidMapSettings({ biome: 'autumn', hour: 5.5, curviness: 10 })).toBe(true);
  });

  it('rejects invalid values and out-of-range controls', () => {
    expect(isValidMapSettings({ biome: 'green' })).toBe(false);
    expect(isValidMapSettings({ hour: 24.1 })).toBe(false);
    expect(isValidMapSettings({ curviness: Number.NaN })).toBe(false);
    expect(isValidMapSettings({ hilliness: -1 })).toBe(false);
    expect(isValidMapSettings({ quality: 'ultra' })).toBe(false);
    expect(isValidMapSettings({ mapSource: 'supabase' })).toBe(false);
    expect(isValidMapSettings({ mapSource: 'preset', presetName: 'Unknown map' })).toBe(false);
  });

  it('scales scenery and weather particle counts by quality', () => {
    expect(sceneryTreeCount('fast', 'medium')).toBeLessThan(
      sceneryTreeCount('high', 'medium'),
    );
    expect(weatherParticleCount('heavy-rain', 'high')).toBe(
      QUALITY_CONFIG.high.rainParticles * 2,
    );
    expect(weatherParticleCount('fog', 'medium')).toBe(0);
  });

  it('applies weather grip only when enabled and generates a UTC daily seed', () => {
    expect(weatherGripMultiplier('rain', false)).toBe(1);
    expect(weatherGripMultiplier('rain', true)).toBe(0.8);
    expect(dailySeed()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
