import { describe, expect, it } from 'vitest';
import {
  calculatePresetSummary,
  calculateCarSummary,
  gearSpeedAtRedline,
  gearingRatios,
  powerHpAtRpm,
  presetGearSpeedAtRedline,
  torqueAtRpm,
  updateTurbo,
} from './vehicle-dynamics';
import { getCarPreset } from './car-presets';

describe('vehicle dynamics', () => {
  it('keeps first gear in range and independent of redline', () => {
    expect(gearSpeedAtRedline(1)).toBeGreaterThanOrEqual(45);
    expect(gearSpeedAtRedline(1)).toBeLessThanOrEqual(56);
    expect(gearingRatios(5500)[1]).not.toBe(gearingRatios(9500)[1]);
  });

  it('scales every gear with gearing and leaves redline as engine rpm', () => {
    for (let gear = 1; gear <= 6; gear += 1) {
      expect(gearSpeedAtRedline(gear, 1.25)).toBeCloseTo(gearSpeedAtRedline(gear, 1) * 1.25);
    }
  });

  it('shows power, weight, and grip effects', () => {
    const slow = calculateCarSummary({ hp: 80, massKg: 1200, redline: 7000, gearing: 1, grip: 1 });
    const fast = calculateCarSummary({ hp: 200, massKg: 1200, redline: 7000, gearing: 1, grip: 1 });
    const heavy = calculateCarSummary({ hp: 200, massKg: 1800, redline: 7000, gearing: 1, grip: 1 });
    const lowGrip = calculateCarSummary({ hp: 200, massKg: 1200, redline: 7000, gearing: 1, grip: 0.7 });
    const highGrip = calculateCarSummary({ hp: 200, massKg: 1200, redline: 7000, gearing: 1, grip: 1.3 });

    expect(fast.zeroTo100Seconds).toBeLessThan(slow.zeroTo100Seconds);
    expect(heavy.zeroTo100Seconds).toBeGreaterThan(fast.zeroTo100Seconds);
    expect(lowGrip.braking100To0Metres).toBeGreaterThan(highGrip.braking100To0Metres);
    expect(highGrip.maxLateralG).toBeGreaterThan(lowGrip.maxLateralG);
  });

  it('lags turbo boost and blow-off occurs on lift', () => {
    let boost = 0;
    for (let i = 0; i < 50; i += 1) {
      const next = updateTurbo(boost, 1, 5000, 7000, 1 / 60);
      boost = next.boost;
    }
    expect(boost).toBeGreaterThan(0.2);
    const lifted = updateTurbo(boost, 0, 5000, 7000, 1 / 60);
    expect(lifted.boost).toBeLessThan(boost);
    expect(lifted.blowOff).toBe(true);
  });

  it('matches supplied power anchors without turbo lift torque gain', () => {
    const c8 = getCarPreset('corvette-c8-z06');
    const m4 = getCarPreset('bmw-m4-competition');
    if (!c8 || !m4) throw new Error('Required car preset is missing');
    expect(powerHpAtRpm(c8, c8.peakPowerRpm)).toBeCloseTo(c8.peakPowerHp, 0);
    expect(powerHpAtRpm(m4, m4.peakPowerRpm)).toBeCloseTo(m4.peakPowerHp, 0);
    expect(torqueAtRpm(m4, 4000, 0)).toBeLessThan(torqueAtRpm(m4, 4000, 1));
    expect(torqueAtRpm(m4, 4000, 2)).toBe(torqueAtRpm(m4, 4000, 1));
  });

  it('calculates preset redline speeds and headless benchmark summaries', () => {
    const supra = getCarPreset('toyota-gr-supra-30');
    if (!supra) throw new Error('Supra preset is missing');
    const summary = calculatePresetSummary(supra);
    expect(presetGearSpeedAtRedline(supra, 1)).toBeGreaterThan(50);
    expect(summary.gearSpeedsKmh).toHaveLength(supra.gearRatios.length);
    expect(Number.isFinite(summary.zeroTo100Seconds)).toBe(true);
    expect(summary.topSpeedKmh).toBeLessThanOrEqual((supra.speedLimiterKmh ?? Infinity) + 1);
    expect(summary.powerToWeight).toBeCloseTo(supra.peakPowerHp / (supra.massKg / 1000));
  });
});
