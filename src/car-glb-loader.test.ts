import { describe, expect, it } from 'vitest';
import { hasGlbMagic, loadOptionalCarModel } from './car-glb-loader';
import { getCarPreset } from './car-presets';

describe('optional GLB loading', () => {
  it('checks the binary glTF magic before parsing', () => {
    expect(hasGlbMagic(new Uint8Array([0x67, 0x6c, 0x54, 0x46]))).toBe(true);
    expect(hasGlbMagic(new Uint8Array([0x3c, 0x68, 0x74, 0x6d]))).toBe(false);
    expect(hasGlbMagic(new Uint8Array([0x67, 0x6c]))).toBe(false);
  });

  it('ignores an HTML 200 fallback instead of parsing it as a model', async () => {
    const preset = getCarPreset('corvette-c8-z06');
    if (!preset) throw new Error('Expected the Corvette preset');
    const model = await loadOptionalCarModel(preset, async () => new Response(
      '<!doctype html><html></html>',
      { status: 200, headers: { 'content-type': 'text/html' } },
    ));
    expect(model).toBeNull();
  });
});
