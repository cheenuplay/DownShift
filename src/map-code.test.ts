import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_SETTINGS,
  MAP_PRESETS,
  mapGenerationSeed,
  type MapSettings,
} from './map-settings';
import { decodeMapCode, encodeMapCode } from './map-code';

describe('map code generation source', () => {
  it('uses the selected preset seed and preserves preset mode in shared map codes', () => {
    const preset = MAP_PRESETS.find((candidate) => candidate.label === 'Desert Highway');
    if (!preset) throw new Error('Desert Highway preset is missing');

    const settings: MapSettings = {
      ...DEFAULT_MAP_SETTINGS,
      ...preset.settings,
      seed: 'manual-seed',
      mapSource: 'preset',
      presetName: preset.label,
    };

    expect(mapGenerationSeed(settings)).toBe('Preset_Desert Highway');

    const result = decodeMapCode(encodeMapCode(settings));
    if (!result.ok) throw new Error(result.error);
    expect(result.settings.mapSource).toBe('preset');
    expect(result.settings.presetName).toBe(preset.label);
    expect(mapGenerationSeed(result.settings)).toBe('Preset_Desert Highway');
  });

  it('uses the manual seed when seed-map mode is selected', () => {
    const settings: MapSettings = {
      ...DEFAULT_MAP_SETTINGS,
      seed: 'manual-seed',
      mapSource: 'seed',
      presetName: null,
    };

    expect(mapGenerationSeed(settings)).toBe('manual-seed');
  });
});
