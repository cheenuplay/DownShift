import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getCarPreset } from './car-presets';
import {
  buildCarModel,
  setBrakeLights,
  setCarWheels,
  setModelPaint,
  triangleCount,
} from './car-models';

describe('procedural vehicle models', () => {
  it('provides named cosmetic parts within the model and triangle budgets', () => {
    const preset = getCarPreset('corvette-c8-z06');
    if (!preset) throw new Error('Expected the Corvette preset');
    const model = buildCarModel(preset);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());

    expect(model.getObjectByName('body')).toBeInstanceOf(THREE.Mesh);
    for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      expect(model.getObjectByName(name)).toBeDefined();
    }
    expect(size.x).toBeLessThan(preset.widthM + 0.5);
    expect(size.z).toBeLessThan(preset.lengthM + 0.5);
    expect(triangleCount(model)).toBeLessThan(3000);
  });

  it('updates paint, wheel pose, and brake lights without rebuilding the model', () => {
    const preset = getCarPreset('toyota-gr-supra-30');
    if (!preset) throw new Error('Expected the Supra preset');
    const model = buildCarModel(preset);
    const body = model.getObjectByName('body');
    const frontWheel = model.getObjectByName('wheel_fl');
    const brakeLight = model.getObjectByName('brake_light_-1');
    if (!(body instanceof THREE.Mesh) || !(frontWheel instanceof THREE.Object3D)) {
      throw new Error('Expected named body and front wheel parts');
    }
    if (!(brakeLight instanceof THREE.Mesh) || !(brakeLight.material instanceof THREE.MeshStandardMaterial)) {
      throw new Error('Expected standard-material brake lights');
    }

    setModelPaint(model, 0x123456);
    setCarWheels(model, 0.4, 0.2);
    setBrakeLights(model, true);

    const paint = Array.isArray(body.material) ? body.material[0] : body.material;
    expect(paint).toBeInstanceOf(THREE.MeshStandardMaterial);
    if (paint instanceof THREE.MeshStandardMaterial) expect(paint.color.getHex()).toBe(0x123456);
    expect(frontWheel.rotation.x).toBeCloseTo(0.4);
    expect(brakeLight.material.emissiveIntensity).toBeGreaterThan(1);
  });

  it('builds the Tesla Model S Plaid without exhaust tips within the triangle budget', () => {
    const preset = getCarPreset('tesla-model-s-plaid');
    if (!preset) throw new Error('Expected the Tesla Model S Plaid preset');
    const model = buildCarModel(preset);
    expect(model.getObjectByName('body')).toBeInstanceOf(THREE.Mesh);
    expect(model.getObjectByName('exhaust_1')).toBeUndefined();
    expect(model.getObjectByName('panoramic_roof')).toBeInstanceOf(THREE.Mesh);
    expect(triangleCount(model)).toBeLessThan(3000);
  });
});
